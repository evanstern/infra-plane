// Audit review (T083, US5, FR-017, FR-019). Operator session only; mounted under /api.
//
// GET  /api/audit          ?from&to&actor&vmid&outcome&planId&cursor
//                          → { entries: AuditEntryJson[], nextCursor }, newest first   (query_audit)
// POST /api/audit/verify   → { intact: true } | { intact: false, firstBrokenSeq, reason } (verify_audit)
//
// Filters are exact matches the record store applies (actor → actorKey, vmid, outcome, planId)
// plus a createdAt range; nothing is post-filtered. Reading the audit log is itself audited.
// The MCP tools query_audit and verify_audit share parseAuditQuery and runAuditQuery.
import {
  type AuditEntryView,
  type AuditPage,
  auditQuerySchema,
  type DeepReadonly,
  type VerifyResult,
} from "@infra-plane/contracts";
import {
  AUDIT_OUTCOMES,
  type AuditEntry,
  type AuditFilter,
  type AuditOutcome,
  GateError,
  isAuditOutcome,
  isPortError,
  queryAudit,
} from "@infra-plane/core";
import { Hono } from "hono";
import type { AppEnv, AppServices } from "../env.js";
import { audited } from "./audited.js";
import { parseInput } from "./input.js";

/** Entries per page. */
export const AUDIT_PAGE_SIZE = 50;

export type AuditEntryJson = DeepReadonly<AuditEntryView>;

const iso = (d: unknown): string => (d instanceof Date ? d.toISOString() : String(d));

/** An entry with `at` and `createdAt` as ISO strings (the Postgres store returns `at` as one). */
export const auditEntryJson = (e: AuditEntry) =>
  ({
    ...e,
    at: iso(e.at),
    createdAt: iso(e.createdAt),
  }) satisfies AuditEntryJson;

export interface AuditQuery {
  readonly filter: AuditFilter;
  readonly cursor?: string;
}

/** Raw filter values as they arrive from a query string or tool arguments. */
export interface RawAuditQuery {
  readonly from?: unknown;
  readonly to?: unknown;
  readonly actor?: unknown;
  readonly vmid?: unknown;
  readonly outcome?: unknown;
  readonly planId?: unknown;
  readonly cursor?: unknown;
}

const present = (v: unknown): boolean => v !== undefined && v !== null && v !== "";

const text = (name: string, v: unknown): string => {
  if (typeof v !== "string") throw new GateError("bad-input", `${name} must be a string`);
  return v;
};

const time = (name: string, v: unknown): Date => {
  const d = new Date(text(name, v));
  if (Number.isNaN(d.getTime())) {
    throw new GateError("bad-input", `${name} must be an ISO-8601 date-time`);
  }
  return d;
};

/** Validates raw filters; throws GateError("bad-input") naming the first bad one. */
export const parseAuditQuery = (raw: RawAuditQuery): AuditQuery => {
  const filter: {
    from?: Date;
    to?: Date;
    actor?: string;
    vmid?: number;
    outcome?: AuditOutcome;
    planId?: string;
  } = {};
  if (present(raw.from)) filter.from = time("from", raw.from);
  if (present(raw.to)) filter.to = time("to", raw.to);
  if (present(raw.actor)) filter.actor = text("actor", raw.actor);
  if (present(raw.vmid)) {
    const n = typeof raw.vmid === "string" && /^\d+$/.test(raw.vmid) ? Number(raw.vmid) : raw.vmid;
    if (typeof n !== "number" || !Number.isInteger(n) || n <= 0) {
      throw new GateError("bad-input", "vmid must be a positive integer");
    }
    filter.vmid = n;
  }
  if (present(raw.outcome)) {
    if (!isAuditOutcome(raw.outcome)) {
      throw new GateError("bad-input", `outcome must be one of ${AUDIT_OUTCOMES.join(", ")}`);
    }
    filter.outcome = raw.outcome;
  }
  if (present(raw.planId)) filter.planId = text("planId", raw.planId);
  return present(raw.cursor) ? { filter, cursor: text("cursor", raw.cursor) } : { filter };
};

/** One page of matching entries, newest first. */
export const runAuditQuery = async (
  services: AppServices,
  q: AuditQuery,
): Promise<DeepReadonly<AuditPage>> => {
  try {
    const page = await queryAudit(services.store, q.filter, {
      limit: AUDIT_PAGE_SIZE,
      ...(q.cursor !== undefined ? { cursor: q.cursor } : {}),
    });
    return { entries: page.items.map(auditEntryJson), nextCursor: page.nextCursor };
  } catch (err) {
    if (isPortError(err, "Invalid")) throw new GateError("bad-input", "invalid cursor");
    if (isPortError(err, "Unreachable")) {
      throw new GateError("unreachable", "record store unreachable; try again");
    }
    throw err;
  }
};

export const auditRoutes = (): Hono<AppEnv> => {
  const r = new Hono<AppEnv>();

  r.get("/", async (c) => {
    const raw = c.req.query();
    return audited(c, "query_audit", { args: raw }, async () =>
      c.json(
        await runAuditQuery(c.get("services"), parseAuditQuery(parseInput(auditQuerySchema, raw))),
      ),
    );
  });

  r.post("/verify", async (c) =>
    audited(c, "verify_audit", {}, async () =>
      c.json((await c.get("services").audit.verify()) satisfies DeepReadonly<VerifyResult>),
    ),
  );

  return r;
};
