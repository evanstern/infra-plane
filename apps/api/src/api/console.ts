// The console websocket (spec 062, FR-005, research R4): GET /api/console/:vmid upgrades to a
// websocket and pipes binary frames between the operator's browser and the hypervisor console the
// core's console-session service opened. Gate, before the upgrade completes:
//   - no Authorization header (agent keys are refused, ADR-0013),
//   - the Origin equals the origin of IP_PUBLIC_URL (a cross-site page cannot open a console),
//   - a live operator session cookie,
//   - a numeric vmid.
// After the upgrade the service decides (operator only, one per VM per operator, VM running); its
// refusals close the socket with an application code 4000 + the registry status and the registry
// code as the reason. Nothing is logged or stored here: frames are piped, never parsed, and no
// credential, ticket or hypervisor address exists in this file's scope.
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { type ErrorCode, errorEnvelope, statusOf } from "@infra-plane/contracts";
import {
  type Actor,
  type AuditService,
  ConsoleError,
  type ConsoleSession,
  type ConsoleSessions,
  type RecordStorePort,
} from "@infra-plane/core";
import { parse as parseCookie } from "hono/utils/cookie";
import { type RawData, WebSocketServer } from "ws";
import { createSessionManager, operatorActor, SESSION_COOKIE } from "../auth/session.js";

export const CONSOLE_PATH = /^\/api\/console\/([^/?#]+)$/;
/** Largest single frame accepted from the browser; the VM's input is small. */
const MAX_FRAME_BYTES = 1 << 20;

export interface ConsoleUpgradeDeps {
  readonly config: { readonly publicUrl: string };
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  readonly audit: AuditService;
  readonly consoleSessions: ConsoleSessions;
}

/** Handles an HTTP upgrade request; resolves false when the path is not a console path. */
export type ConsoleUpgrade = (
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer,
) => Promise<boolean>;

const toBytes = (data: RawData): Uint8Array => {
  if (Array.isArray(data)) return new Uint8Array(Buffer.concat(data));
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
};

export const createConsoleUpgrade = (deps: ConsoleUpgradeDeps): ConsoleUpgrade => {
  const sessions = createSessionManager({
    store: deps.store,
    clock: deps.clock,
    publicUrl: deps.config.publicUrl,
  });
  const expectedOrigin = new URL(deps.config.publicUrl).origin;
  const wss = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    maxPayload: MAX_FRAME_BYTES,
    handleProtocols: (offered) => (offered.has("binary") ? "binary" : false),
  });

  const refuse = async (
    socket: Duplex,
    code: ErrorCode,
    actor: Actor,
    reason: string,
    path: string,
  ): Promise<void> => {
    await deps.audit
      .record({
        kind: "change",
        actor,
        surface: "ui",
        tool: `GET ${path}`,
        outcome: "refused",
        reason,
      })
      .catch(() => undefined);
    const body = JSON.stringify(errorEnvelope(code));
    const status = statusOf(code);
    socket.end(
      `HTTP/1.1 ${status} ${code === "unauthenticated" ? "Unauthorized" : "Refused"}\r\n` +
        "Content-Type: application/json\r\n" +
        `Content-Length: ${Buffer.byteLength(body)}\r\n` +
        "Connection: close\r\n\r\n" +
        body,
    );
  };

  return async (req, socket, head) => {
    const path = (req.url ?? "").split("?")[0] ?? "";
    const m = CONSOLE_PATH.exec(path);
    if (!m) return false;
    socket.on("error", () => undefined);
    const anonymous: Actor = { kind: "anonymous" };

    if (req.headers.authorization !== undefined) {
      await refuse(
        socket,
        "unauthenticated",
        anonymous,
        "Authorization headers (agent keys) are not accepted on /api",
        path,
      );
      return true;
    }
    const token = parseCookie(req.headers.cookie ?? "", SESSION_COOKIE)[SESSION_COOKIE];
    const session = await sessions.resolve(token).catch(() => null);
    if (!session) {
      await refuse(socket, "unauthenticated", anonymous, "no operator session", path);
      return true;
    }
    const actor = operatorActor(session);
    if (req.headers.origin !== expectedOrigin) {
      await refuse(socket, "csrf-failed", actor, "Origin missing or not same-origin", path);
      return true;
    }
    const raw = m[1] as string;
    if (!/^\d+$/.test(raw)) {
      await refuse(socket, "bad-input", actor, "vmid must be a positive integer", path);
      return true;
    }
    const vmid = Number(raw);

    wss.handleUpgrade(req, socket, head, (ws) => {
      // Frames that arrive while the session is still opening are held, then sent in order.
      const held: Uint8Array[] = [];
      let live: ConsoleSession | null = null;
      let gone = false;
      ws.on("message", (data, isBinary) => {
        if (!isBinary) return;
        const bytes = toBytes(data);
        if (live) live.send(bytes);
        else held.push(bytes);
      });
      ws.on("error", () => undefined);
      ws.on("close", () => {
        gone = true;
        void live?.close("operator");
      });

      deps.consoleSessions.open(actor, vmid).then(
        (s) => {
          if (gone) {
            void s.close("operator");
            return;
          }
          live = s;
          s.onMessage((d) => {
            if (ws.readyState === ws.OPEN) ws.send(d, { binary: true });
          });
          s.onClose((why) => {
            if (ws.readyState === ws.OPEN) ws.close(1000, why);
          });
          for (const f of held.splice(0)) s.send(f);
        },
        (err: unknown) => {
          if (err instanceof ConsoleError) ws.close(4000 + statusOf(err.code), err.code);
          else ws.close(1011, "internal");
        },
      );
    });
    return true;
  };
};
