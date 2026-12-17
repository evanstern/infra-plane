// The sandbox service (ADR-0136, spec 181 D5, D6): the only caller of the SandboxPort. It opens a
// sandbox under policy, keeps a `sandbox` record of each one, audits every open, exec and close,
// screens exec output with the guard before it is stored or shown, and reaps what is idle or
// untracked. Nothing here takes a credential: `env` names that look like a secret are refused.
import {
  type GuardVerdict,
  SANDBOX_EXCERPT_MAX,
  type SandboxesResponse,
  type SandboxLimits,
  type SandboxNetwork,
  type SandboxView,
} from "@infra-plane/contracts";
import type { Actor, AuditSurface } from "../../domain/audit.js";
import { newId } from "../../domain/ids.js";
import { GateError } from "../../domain/plan.js";
import { redactSecrets } from "../../domain/redact.js";
import { type AuthzContext, ESTATE_RESOURCE } from "../../ports/authorization.js";
import { isPortError } from "../../ports/errors.js";
import type { GuardPort } from "../../ports/guard.js";
import type { RecordStorePort, StoredRecord } from "../../ports/record-store.js";
import type { Sandbox, SandboxPort } from "../../ports/sandbox.js";
import type { AuditService } from "../audit-service.js";
import type { AuthorizationService } from "../authz/service.js";

/** Environment names that look like a secret are refused: a sandbox has no credentials. */
const SECRET_ENV_NAME =
  /pass(?:word|wd)?|secret|token|api[_-]?key|private[_-]?key|credential|auth/i;
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const EXEC_TIMEOUT_MAX_SEC = 600;
const PAGE = 100;
/** Closed sandboxes older than this stay out of the list. */
const RECENT_CLOSED_MS = 24 * 3600_000;

export interface SandboxRecord extends StoredRecord {
  readonly adapter: string;
  /** The adapter's own id for it. */
  readonly ref: string;
  readonly image: string;
  readonly purpose: string;
  readonly opener: Actor;
  readonly limits: SandboxLimits;
  readonly network: SandboxNetwork;
  readonly openedAt: string;
  readonly lastUsedAt: string;
  readonly closedAt: string | null;
  readonly closeReason: SandboxView["closeReason"];
  readonly closeError: string | null;
  readonly planId: string | null;
}

export interface SandboxOpenRequest {
  readonly purpose: string;
  readonly image: string;
  readonly cpu?: number;
  readonly memoryMb?: number;
  readonly diskMb?: number;
  readonly network?: SandboxNetwork;
  readonly idleSec?: number;
  readonly planId?: string | null;
}

export interface SandboxExecRequest {
  readonly argv: readonly string[];
  readonly cwd?: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly timeoutSec?: number;
  readonly stdin?: string;
}

/** What a caller sees of an exec: never the raw streams, only the screened, capped excerpt. */
export interface SandboxExecOutcome {
  readonly exitCode: number;
  readonly timedOut: boolean;
  readonly truncated: boolean;
  readonly excerpt: string;
  /** The guard's verdict when it was not a plain pass. */
  readonly guard?: GuardVerdict;
  readonly durationMs: number;
}

export interface SandboxReapResult {
  readonly idle: number;
  readonly leftovers: number;
  readonly errors: number;
}

export interface SandboxService {
  readonly adapter: string;
  readonly defaults: SandboxLimits;
  readonly maxOpen: number;
  readonly execTimeoutSec: number;
  status(): Promise<SandboxesResponse>;
  list(): Promise<SandboxView[]>;
  open(actor: Actor, req: SandboxOpenRequest): Promise<SandboxView>;
  exec(actor: Actor, id: string, req: SandboxExecRequest): Promise<SandboxExecOutcome>;
  putFile(actor: Actor, id: string, path: string, bytes: Uint8Array, mode?: number): Promise<void>;
  /** Closes it; an operator's Close button and the reaper both land here. */
  close(
    actor: Actor,
    id: string,
    reason?: NonNullable<SandboxView["closeReason"]>,
  ): Promise<SandboxView>;
  /** Closes idle sandboxes and untracked leftovers; audits each as `sandbox.reaped`. */
  reap(): Promise<SandboxReapResult>;
  /** Sandboxes the reaper could not close: for the Inbox. */
  stuck(): Promise<readonly SandboxView[]>;
}

export interface SandboxServiceOptions {
  readonly port: SandboxPort;
  readonly store: RecordStorePort;
  readonly audit: AuditService;
  readonly guard: GuardPort;
  readonly authz?: AuthorizationService;
  readonly maxOpen: number;
  readonly defaults: SandboxLimits;
  readonly execTimeoutSec: number;
  /** How many recipes the checks file holds (for status). */
  readonly recipes?: number;
  readonly clock: () => Date;
}

const surfaceOf = (actor: Actor): AuditSurface =>
  actor.kind === "operator" ? "ui" : actor.kind === "agent" ? "mcp" : "system";

const viewOf = (r: SandboxRecord): SandboxView => ({
  id: r.id,
  adapter: r.adapter,
  image: r.image,
  purpose: r.purpose,
  opener: r.opener,
  limits: r.limits,
  network: r.network,
  openedAt: r.openedAt,
  lastUsedAt: r.lastUsedAt,
  closedAt: r.closedAt,
  closeReason: r.closeReason,
  closeError: r.closeError,
});

/** Cuts text to the excerpt cap by characters, marking the cut. */
export const excerptOf = (text: string): string =>
  text.length <= SANDBOX_EXCERPT_MAX ? text : `${text.slice(0, SANDBOX_EXCERPT_MAX - 1)}…`;

const networkLabel = (n: SandboxNetwork): string =>
  n === "none" ? "none" : `allow:${n.allow.join(",")}`;

export const createSandboxService = (o: SandboxServiceOptions): SandboxService => {
  const { port, store, audit, guard } = o;
  let lastReapAt: string | null = null;

  const all = async (): Promise<SandboxRecord[]> => {
    const out: SandboxRecord[] = [];
    let cursor: string | undefined;
    do {
      const page = await store.query<SandboxRecord>(
        "sandbox",
        {},
        cursor === undefined ? { limit: PAGE } : { limit: PAGE, cursor },
      );
      out.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor !== undefined);
    return out;
  };

  const need = async (id: string): Promise<SandboxRecord> => {
    const r = await store.get<SandboxRecord>("sandbox", id);
    if (!r) throw new GateError("sandbox.not_found", "that sandbox is not known");
    return r;
  };

  const save = async (
    prev: SandboxRecord,
    patch: Partial<SandboxRecord>,
  ): Promise<SandboxRecord> => {
    const next = { ...prev, ...patch, version: prev.version + 1 } as SandboxRecord;
    await store.compareAndSet("sandbox", prev.id, prev.version, next);
    return next;
  };

  const record = (
    actor: Actor,
    tool: string,
    target: Record<string, unknown>,
    args: Record<string, unknown>,
    outcome: "succeeded" | "failed" | "refused",
    reason: string | null,
    extra: {
      planId?: string | null;
      authz?: { decision: "allow" | "deny"; policyIds: string[] };
    } = {},
  ) =>
    audit.record({
      kind: "change",
      actor,
      surface: surfaceOf(actor),
      tool,
      target,
      args,
      planId: extra.planId ?? null,
      outcome,
      reason,
      ...(extra.authz ? { authz: extra.authz } : {}),
    });

  /** The policy gate of an open (spec 181 D5). Throws GateError `authz.denied`. */
  const authorize = async (
    actor: Actor,
    ctx: NonNullable<AuthzContext["sandbox"]>,
    elevated: boolean,
  ): Promise<string[]> => {
    const deny = (why: string): never => {
      throw new GateError("authz.denied", why, { action: "sandbox.open" });
    };
    if (actor.kind === "anonymous") return deny("sign in to open a sandbox");
    if (actor.kind === "system") {
      // The app's own check job: allowed within the defaults only; no policy can widen it.
      return elevated
        ? deny("the check job may only open a sandbox within the defaults")
        : ["system"];
    }
    const authz = o.authz;
    const context: AuthzContext = {
      effect: "change",
      reversible: true,
      taint: "clean",
      sandbox: ctx,
    };
    const ids: string[] = [];
    if (authz?.enforcing) {
      const d = await authz.check(actor, "sandbox.open", ESTATE_RESOURCE, context, "change");
      ids.push(...d.policyIds);
      if (d.decision !== "allow") return deny(authz.refusal("change", ESTATE_RESOURCE, d).message);
    } else if (actor.kind === "agent") {
      return deny("an agent may not open a sandbox unless a policy allows it");
    }
    if (elevated) {
      if (!authz?.enforcing) {
        return deny("a sandbox above the defaults, or for an agent, needs a policy that allows it");
      }
      const d = await authz.check(actor, "sandbox.open.elevated", ESTATE_RESOURCE, context);
      ids.push(...d.policyIds);
      if (d.decision !== "allow") {
        return deny(
          d.policyIds.length > 0
            ? `a sandbox above the defaults, or for an agent, is refused by policy (${d.policyIds.join(", ")})`
            : "a sandbox above the defaults, or for an agent, needs a policy that allows it",
        );
      }
    }
    return ids;
  };

  const closeRecord = async (
    actor: Actor,
    rec: SandboxRecord,
    reason: NonNullable<SandboxView["closeReason"]>,
  ): Promise<SandboxRecord> => {
    if (rec.closedAt !== null) return rec;
    const at = o.clock().toISOString();
    try {
      await port.close({ id: rec.ref, kind: rec.adapter });
    } catch (err) {
      const msg = redactSecrets(err instanceof Error ? err.message : "close failed").slice(0, 300);
      const stuck = await save(rec, { closeError: msg });
      await record(
        actor,
        "sandbox.close",
        { sandbox: rec.id, ref: rec.ref },
        { reason },
        "failed",
        msg,
      );
      throw Object.assign(new GateError("sandbox.unavailable", "the sandbox could not be closed"), {
        record: stuck,
      });
    }
    const done = await save(rec, { closedAt: at, closeReason: reason, closeError: null });
    await record(
      actor,
      "sandbox.close",
      { sandbox: rec.id, ref: rec.ref },
      { reason },
      "succeeded",
      null,
    );
    return done;
  };

  const listAll = async (): Promise<SandboxView[]> => {
    const cutoff = o.clock().getTime() - RECENT_CLOSED_MS;
    return (await all())
      .filter((r) => r.closedAt === null || Date.parse(r.closedAt) >= cutoff)
      .sort((a, b) => (a.openedAt < b.openedAt ? 1 : -1))
      .map(viewOf);
  };
  const list = listAll;

  return {
    adapter: port.kind,
    defaults: o.defaults,
    maxOpen: o.maxOpen,
    execTimeoutSec: o.execTimeoutSec,

    list,

    async status() {
      const list = await listAll();
      return {
        configured: true,
        adapter: port.kind,
        defaults: o.defaults,
        maxOpen: o.maxOpen,
        execTimeoutSec: o.execTimeoutSec,
        openCount: list.filter((s) => s.closedAt === null).length,
        lastReapAt,
        recipes: o.recipes ?? 0,
        detail: port.detail?.() ?? null,
        sandboxes: list,
      };
    },

    async open(actor, req) {
      const limits: SandboxLimits = {
        cpu: req.cpu ?? o.defaults.cpu,
        memoryMb: req.memoryMb ?? o.defaults.memoryMb,
        diskMb: req.diskMb ?? o.defaults.diskMb,
        idleSec: Math.min(req.idleSec ?? o.defaults.idleSec, o.defaults.idleSec),
      };
      const network: SandboxNetwork = req.network ?? "none";
      if (req.purpose.trim() === "" || req.purpose.length > 200) {
        throw new GateError("sandbox.invalid", "a sandbox needs a purpose of up to 200 characters");
      }
      const allowedImages = port.capabilities().images;
      if (allowedImages.length > 0 && !allowedImages.includes(req.image)) {
        throw new GateError(
          "sandbox.image_not_allowed",
          "that image is not on the adapter's allowed list",
        );
      }
      const elevated =
        actor.kind === "agent" ||
        limits.cpu > o.defaults.cpu ||
        limits.memoryMb > o.defaults.memoryMb ||
        limits.diskMb > o.defaults.diskMb ||
        network !== "none";
      const ctx = {
        image: req.image,
        cpu: limits.cpu,
        memoryMb: limits.memoryMb,
        diskMb: limits.diskMb,
        network: networkLabel(network),
        purpose: req.purpose,
      };
      const requested = { ...ctx, idleSec: limits.idleSec };
      let policyIds: string[];
      try {
        policyIds = await authorize(actor, ctx, elevated);
      } catch (err) {
        await record(
          actor,
          "sandbox.open",
          { adapter: port.kind },
          requested,
          "refused",
          err instanceof Error ? err.message : "refused",
          { planId: req.planId ?? null, authz: { decision: "deny", policyIds: [] } },
        );
        throw err;
      }
      const open = (await all()).filter((r) => r.closedAt === null).length;
      if (open >= o.maxOpen) {
        await record(
          actor,
          "sandbox.open",
          { adapter: port.kind },
          requested,
          "refused",
          "too many open",
          {
            planId: req.planId ?? null,
          },
        );
        throw new GateError("sandbox.limit", `${o.maxOpen} sandboxes are already open`);
      }
      let sb: Sandbox;
      try {
        sb = await port.open({
          image: req.image,
          cpu: limits.cpu,
          memoryMb: limits.memoryMb,
          diskMb: limits.diskMb,
          network,
          idleSec: limits.idleSec,
          labels: { purpose: req.purpose },
        });
      } catch (err) {
        const msg = redactSecrets(err instanceof Error ? err.message : "open failed").slice(0, 300);
        await record(actor, "sandbox.open", { adapter: port.kind }, requested, "failed", msg, {
          planId: req.planId ?? null,
          authz: { decision: "allow", policyIds },
        });
        if (isPortError(err, "Invalid")) throw new GateError("sandbox.invalid", msg);
        throw new GateError("sandbox.unavailable", "the sandbox could not be opened");
      }
      const now = o.clock();
      const rec: SandboxRecord = {
        id: newId("sandbox"),
        version: 1,
        createdAt: now,
        adapter: port.kind,
        ref: sb.id,
        image: req.image,
        purpose: req.purpose,
        opener: actor,
        limits,
        network,
        openedAt: sb.openedAt,
        lastUsedAt: now.toISOString(),
        closedAt: null,
        closeReason: null,
        closeError: null,
        planId: req.planId ?? null,
      };
      await store.put("sandbox", rec);
      await record(
        actor,
        "sandbox.open",
        { sandbox: rec.id, ref: sb.id, adapter: port.kind },
        requested,
        "succeeded",
        null,
        { planId: req.planId ?? null, authz: { decision: "allow", policyIds } },
      );
      return viewOf(rec);
    },

    async exec(actor, id, req) {
      const rec = await need(id);
      if (rec.closedAt !== null) throw new GateError("sandbox.not_found", "that sandbox is closed");
      if (
        req.argv.length === 0 ||
        req.argv.some((a) => typeof a !== "string" || a === "" || a.length > 4096)
      ) {
        throw new GateError("sandbox.invalid", "argv must be a non-empty list of strings");
      }
      for (const name of Object.keys(req.env ?? {})) {
        if (!ENV_NAME.test(name) || SECRET_ENV_NAME.test(name)) {
          throw new GateError(
            "sandbox.invalid",
            "an environment name is not valid, or looks like a secret: a sandbox has no credentials",
          );
        }
      }
      const timeoutSec = Math.min(req.timeoutSec ?? o.execTimeoutSec, EXEC_TIMEOUT_MAX_SEC);
      const started = o.clock().getTime();
      let raw: Awaited<ReturnType<SandboxPort["exec"]>>;
      try {
        raw = await port.exec({ id: rec.ref, kind: rec.adapter }, req.argv, {
          timeoutSec,
          ...(req.cwd === undefined ? {} : { cwd: req.cwd }),
          ...(req.env === undefined ? {} : { env: req.env }),
          ...(req.stdin === undefined ? {} : { stdin: req.stdin }),
        });
      } catch (err) {
        const msg = redactSecrets(err instanceof Error ? err.message : "exec failed").slice(0, 300);
        await record(actor, "sandbox.exec", { sandbox: id }, { argv: req.argv }, "failed", msg, {
          planId: rec.planId,
        });
        throw new GateError("sandbox.unavailable", "the command could not be run in the sandbox");
      }
      const durationMs = Math.max(0, o.clock().getTime() - started);
      const text = redactSecrets([raw.stdout, raw.stderr].filter((t) => t !== "").join("\n"));
      let verdict: GuardVerdict;
      try {
        verdict = await guard.check({
          stage: "tool_result",
          text,
          origin: { kind: "tool", id: "sandbox" },
          tool: "sandbox.exec",
        });
      } catch {
        // A guard that cannot answer blocks: the output is untrusted and nothing else vouches for it.
        verdict = {
          decision: "block",
          reasons: [
            { code: "guard-unavailable", message: "the guard could not screen the output" },
          ],
          spans: [],
          adapter: "sandbox",
          ms: 0,
        };
      }
      const excerpt =
        verdict.decision === "block"
          ? excerptOf(
              `The output was withheld by the guard: ${verdict.reasons.map((r) => r.message).join(" ")}`,
            )
          : excerptOf(text);
      const fresh = await need(id);
      await save(fresh, { lastUsedAt: o.clock().toISOString() });
      await record(
        actor,
        "sandbox.exec",
        { sandbox: id, ref: rec.ref },
        { argv: req.argv, cwd: req.cwd ?? null, timeoutSec },
        raw.timedOut || raw.exitCode !== 0 ? "failed" : "succeeded",
        null,
        { planId: rec.planId },
      ).then(() => undefined);
      return {
        exitCode: raw.exitCode,
        timedOut: raw.timedOut,
        truncated: raw.truncated,
        excerpt,
        ...(verdict.decision === "pass" ? {} : { guard: verdict }),
        durationMs,
      };
    },

    async putFile(_actor, id, path, bytes, mode) {
      const rec = await need(id);
      if (rec.closedAt !== null) throw new GateError("sandbox.not_found", "that sandbox is closed");
      try {
        await port.putFile({ id: rec.ref, kind: rec.adapter }, path, bytes, mode);
      } catch (err) {
        if (isPortError(err, "Invalid")) {
          throw new GateError("sandbox.invalid", err instanceof Error ? err.message : "invalid");
        }
        throw new GateError("sandbox.unavailable", "the file could not be put in the sandbox");
      }
    },

    async close(actor, id, reason = "closed") {
      if (actor.kind === "anonymous")
        throw new GateError("authz.denied", "sign in to close a sandbox");
      if (actor.kind === "agent") {
        throw new GateError("authz.denied", "an agent may not close a sandbox");
      }
      const rec = await need(id);
      return viewOf(await closeRecord(actor, rec, reason));
    },

    async reap() {
      const system: Actor = { kind: "system" };
      const now = o.clock().getTime();
      let idle = 0;
      let leftovers = 0;
      let errors = 0;
      const records = await all();
      const tracked = new Set(records.filter((r) => r.closedAt === null).map((r) => r.ref));
      for (const rec of records) {
        if (rec.closedAt !== null) continue;
        // A sandbox the adapter could not close is retried at every reap, idle or not.
        if (
          rec.closeError === null &&
          now - Date.parse(rec.lastUsedAt) < rec.limits.idleSec * 1000
        ) {
          continue;
        }
        try {
          await closeRecord(system, rec, "idle");
          idle += 1;
          await record(
            system,
            "sandbox.reaped",
            { sandbox: rec.id, ref: rec.ref },
            { why: "idle" },
            "succeeded",
            null,
          );
        } catch {
          errors += 1;
        }
      }
      let found: readonly { id: string; kind: string }[] = [];
      try {
        found = await port.listLeftovers();
      } catch {
        errors += 1;
      }
      for (const ref of found) {
        // Still tracked and open: the idle pass above decides.
        if (tracked.has(ref.id)) continue;
        try {
          await port.close(ref);
          leftovers += 1;
          await record(
            system,
            "sandbox.reaped",
            { ref: ref.id, adapter: ref.kind },
            { why: "leftover" },
            "succeeded",
            null,
          );
        } catch (err) {
          errors += 1;
          const msg = redactSecrets(err instanceof Error ? err.message : "close failed").slice(
            0,
            300,
          );
          await record(
            system,
            "sandbox.reaped",
            { ref: ref.id, adapter: ref.kind },
            { why: "leftover" },
            "failed",
            msg,
          );
          // An untracked leftover has no record to hold the error; give it one so the Inbox names it.
          const existing = records.find((r) => r.ref === ref.id);
          if (existing) {
            const cur = await store.get<SandboxRecord>("sandbox", existing.id);
            if (cur) await save(cur, { closeError: msg });
          } else {
            const t = o.clock();
            await store.put("sandbox", {
              id: newId("sandbox"),
              version: 1,
              createdAt: t,
              adapter: ref.kind,
              ref: ref.id,
              image: "unknown",
              purpose: "untracked leftover",
              opener: system,
              limits: { ...o.defaults },
              network: "none",
              openedAt: t.toISOString(),
              lastUsedAt: t.toISOString(),
              closedAt: null,
              closeReason: null,
              closeError: msg,
              planId: null,
            } satisfies SandboxRecord);
          }
        }
      }
      lastReapAt = o.clock().toISOString();
      return { idle, leftovers, errors };
    },

    async stuck() {
      return (await all()).filter((r) => r.closeError !== null && r.closedAt === null).map(viewOf);
    },
  };
};
