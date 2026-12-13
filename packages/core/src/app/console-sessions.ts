// Console sessions (spec 062, ADR-0034): an operator's live console on a running VM, one per VM per
// operator, closed after 15 minutes without traffic. The service owns the policy and the audit
// trail (`console.open`, `console.close` with duration); the byte channel comes from the
// hypervisor port and is only piped, never parsed or recorded. No ticket, credential or
// hypervisor address passes through here: the port's handle holds them.
import type { ConsoleSessionView, ErrorCode } from "@infra-plane/contracts";
import { type Actor, actorKeyOf } from "../domain/audit.js";
import { newId } from "../domain/ids.js";
import { redactSecrets } from "../domain/redact.js";
import { isPortError } from "../ports/errors.js";
import type { ConsoleHandle, ConsoleStream, HypervisorPort } from "../ports/hypervisor.js";
import type { AuditService } from "./audit-service.js";

/** Idle time after which a session closes (spec 062, FR-005). */
export const CONSOLE_IDLE_MS = 15 * 60_000;

export type ConsoleCloseReason = "operator" | "idle" | "vm-stopped" | "error";

/** A refusal to open a console; `code` is a registry code. */
export class ConsoleError extends Error {
  constructor(
    readonly code: Extract<
      ErrorCode,
      "forbidden" | "not-found" | "console.unavailable" | "console.busy" | "unreachable"
    >,
    message: string,
  ) {
    super(message);
    this.name = "ConsoleError";
  }
}

export interface ConsoleSession {
  readonly id: string;
  readonly vmid: number;
  /** Sends bytes from the operator's browser to the VM; counts as activity. */
  send(data: Uint8Array): void;
  /** Bytes from the VM; counts as activity. One listener. */
  onMessage(listener: (data: Uint8Array) => void): void;
  /** The session ended, with the recorded reason. Fires once. */
  onClose(listener: (reason: ConsoleCloseReason) => void): void;
  /** Ends the session; idempotent. */
  close(reason: ConsoleCloseReason): Promise<void>;
  view(): ConsoleSessionView;
}

export interface ConsoleSessions {
  open(actor: Actor, vmid: number): Promise<ConsoleSession>;
  /** The sessions open now. */
  active(): ConsoleSessionView[];
}

export interface ConsoleTimers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface ConsoleSessionsOptions {
  readonly hypervisor: HypervisorPort;
  readonly audit: AuditService;
  readonly clock?: () => Date;
  /** Idle timeout in ms. Default 15 minutes. */
  readonly idleMs?: number;
  /** Injected for tests; default real timers (unref'd). */
  readonly timers?: ConsoleTimers;
}

const realTimers: ConsoleTimers = {
  set: (fn, ms) => {
    const t = setTimeout(fn, ms);
    t.unref?.();
    return t;
  },
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

const UNAVAILABLE = "a console is not available for this VM";

export const createConsoleSessions = (opts: ConsoleSessionsOptions): ConsoleSessions => {
  const { hypervisor, audit } = opts;
  const clock = opts.clock ?? (() => new Date());
  const idleMs = opts.idleMs ?? CONSOLE_IDLE_MS;
  const timers = opts.timers ?? realTimers;
  /** `operatorKey|vmid` of every open or opening session. */
  const slots = new Set<string>();
  const live = new Map<string, ConsoleSession>();

  const refuse = async (actor: Actor, vmid: number, err: ConsoleError): Promise<never> => {
    await audit
      .record({
        kind: "change",
        actor,
        surface: "ui",
        tool: "console.open",
        target: { vmid },
        outcome: "refused",
        reason: `${err.code}: ${err.message}`,
      })
      .catch(() => undefined);
    throw err;
  };

  return {
    active: () => [...live.values()].map((s) => s.view()),

    async open(actor, vmid) {
      if (actor.kind !== "operator") {
        throw new ConsoleError("forbidden", "only an operator can open a console");
      }
      const operatorKey = actorKeyOf(actor);
      const slot = `${operatorKey}|${vmid}`;
      // Reserved before any await so two concurrent opens cannot both pass.
      if (slots.has(slot)) {
        return refuse(
          actor,
          vmid,
          new ConsoleError("console.busy", "you already have a console open on this VM"),
        );
      }
      slots.add(slot);
      let handle: ConsoleHandle | null = null;
      try {
        const caps = hypervisor.capabilities();
        if (caps.console !== true || !hypervisor.openConsole) {
          throw new ConsoleError("console.unavailable", UNAVAILABLE);
        }
        const listed = (await hypervisor.listVms()).find((v) => v.ref.vmid === vmid);
        if (!listed) throw new ConsoleError("not-found", `no such VM: ${vmid}`);
        const vm = await hypervisor.getVm(listed.ref);
        if (!vm) throw new ConsoleError("not-found", `no such VM: ${vmid}`);
        if (vm.status !== "running") {
          throw new ConsoleError("console.unavailable", "the VM is not running");
        }

        let stream: ConsoleStream;
        try {
          handle = await hypervisor.openConsole(vm.ref);
          stream = await handle.connect();
        } catch (e) {
          if (isPortError(e, "Unreachable")) {
            throw new ConsoleError("unreachable", "hypervisor unreachable; try again");
          }
          if (isPortError(e, "NotFound"))
            throw new ConsoleError("not-found", `no such VM: ${vmid}`);
          throw new ConsoleError("console.unavailable", UNAVAILABLE);
        }

        const id = newId("console");
        const openedAt = clock();
        let closedAt: Date | null = null;
        let reason: ConsoleCloseReason | null = null;
        let reasonDetail: string | null = null;
        let idleTimer: unknown = null;
        let onMessage: ((d: Uint8Array) => void) | null = null;
        // Frames that arrive before the caller attaches its listener (the open is audited first, and
        // a database write takes longer than the adapter's first frame) are held, then replayed.
        const early: Uint8Array[] = [];
        const closeListeners: ((r: ConsoleCloseReason) => void)[] = [];
        let opening = true;
        let authFailedWhileOpening = false;
        let finishing: Promise<void> | null = null;

        const arm = () => {
          if (idleTimer !== null) timers.clear(idleTimer);
          idleTimer = timers.set(() => {
            void session.close("idle");
          }, idleMs);
        };

        const session: ConsoleSession = {
          id,
          vmid,
          send(data) {
            if (reason !== null) return;
            arm();
            stream.send(data);
          },
          onMessage(listener) {
            onMessage = listener;
            for (const d of early.splice(0)) listener(d);
          },
          onClose(listener) {
            closeListeners.push(listener);
          },
          close(why) {
            if (finishing) return finishing;
            reason = why;
            closedAt = clock();
            if (idleTimer !== null) timers.clear(idleTimer);
            slots.delete(slot);
            live.delete(id);
            finishing = (async () => {
              try {
                stream.close();
              } catch {
                // already closed
              }
              await handle?.close().catch(() => undefined);
              for (const l of closeListeners) {
                try {
                  l(why);
                } catch {
                  // a listener never affects the close
                }
              }
              if (!opening) {
                await audit
                  .record({
                    kind: "change",
                    actor,
                    surface: "ui",
                    tool: "console.close",
                    target: { vmid },
                    args: {
                      sessionId: id,
                      reason: why,
                      ...(reasonDetail === null ? {} : { detail: reasonDetail }),
                      durationSec: Math.round((closedAt.getTime() - openedAt.getTime()) / 1000),
                    },
                    outcome: "succeeded",
                  })
                  .catch(() => undefined);
              }
            })();
            return finishing;
          },
          view: () => ({
            id,
            vmid,
            operator: operatorKey,
            opened: openedAt.toISOString(),
            closed: closedAt ? closedAt.toISOString() : null,
            reason,
          }),
        };

        stream.onMessage((data) => {
          if (reason !== null) return;
          arm();
          if (onMessage) onMessage(data);
          else early.push(data);
        });
        stream.onClose((r) => {
          if (opening && r === "console-auth-failed") authFailedWhileOpening = true;
          if (reason !== null) return;
          if (r === "vm-stopped") void session.close("vm-stopped");
          else {
            reasonDetail = r === null ? null : redactSecrets(r).slice(0, 100);
            void session.close("error");
          }
        });

        // Let a close that the adapter raises while the stream is being set up arrive.
        await Promise.resolve();
        await Promise.resolve();
        if (authFailedWhileOpening) {
          opening = true;
          await session.close("error");
          throw new ConsoleError("console.unavailable", UNAVAILABLE);
        }
        opening = false;
        live.set(id, session);
        arm();
        await audit.record({
          kind: "change",
          actor,
          surface: "ui",
          tool: "console.open",
          target: { vmid },
          args: { sessionId: id },
          outcome: "succeeded",
        });
        return session;
      } catch (e) {
        slots.delete(slot);
        await handle?.close().catch(() => undefined);
        if (e instanceof ConsoleError) return refuse(actor, vmid, e);
        throw e;
      }
    },
  };
};
