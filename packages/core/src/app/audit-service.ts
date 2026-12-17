import {
  type Actor,
  type AuditAuthz,
  type AuditBody,
  type AuditEntry,
  type AuditGuard,
  type AuditKind,
  type AuditOutcome,
  type AuditSurface,
  type AuditVia,
  actorKeyOf,
  type ChainResult,
  canonicalJson,
  computeHash,
  GENESIS_HASH,
  verifyChain,
} from "../domain/audit.js";
import { newId } from "../domain/ids.js";
import { redact } from "../domain/redact.js";
import type { PageResult, RecordStorePort } from "../ports/record-store.js";

export interface AuditInput {
  readonly actor: Actor;
  readonly surface: AuditSurface;
  readonly tool: string;
  readonly target?: Readonly<Record<string, unknown>> | null;
  readonly args?: unknown;
  readonly planId?: string | null;
  readonly outcome: AuditOutcome;
  readonly reason?: string | null;
  /**
   * Required (spec 101 D1) so no caller is left out silently: "read" for a call that only looks,
   * "change" for everything that changes, decides or refuses a change. Hashed like other fields.
   */
  readonly kind: AuditKind;
  /** Set by the chat tool loop (ADR-0023); written, and hashed, only when present. */
  readonly via?: AuditVia;
  readonly conversationId?: string;
  readonly turnId?: string;
  /** The decision and the policy ids behind it (ADR-0133); written, and hashed, only when present. */
  readonly authz?: AuditAuthz;
  /** The turn's taint and guard verdicts (spec 173 D7); written, and hashed, only when present. */
  readonly guard?: AuditGuard;
}

export interface AuditService {
  record(input: AuditInput): Promise<AuditEntry>;
  verify(): Promise<ChainResult>;
}

/** Audit query filters; each is an exact match on a top-level field, never a post-filter. */
export interface AuditFilter {
  readonly from?: Date;
  readonly to?: Date;
  /** Matches `actorKey` (see actorKeyOf). */
  readonly actor?: string;
  readonly vmid?: number;
  readonly outcome?: AuditOutcome;
  readonly planId?: string;
  readonly surface?: AuditSurface;
  /** Exact match on `kind`; entries written before it existed match neither value. */
  readonly kind?: AuditKind;
}

/** One page of audit entries, newest first. */
export const queryAudit = (
  store: RecordStorePort,
  filter: AuditFilter,
  page: { readonly limit: number; readonly cursor?: string },
): Promise<PageResult<AuditEntry>> => {
  const where: Record<string, string | number> = {};
  if (filter.actor !== undefined) where.actorKey = filter.actor;
  if (filter.vmid !== undefined) where.vmid = filter.vmid;
  if (filter.outcome !== undefined) where.outcome = filter.outcome;
  if (filter.planId !== undefined) where.planId = filter.planId;
  if (filter.surface !== undefined) where.surface = filter.surface;
  if (filter.kind !== undefined) where.kind = filter.kind;
  return store.query<AuditEntry>(
    "audit",
    {
      ...(filter.from ? { from: filter.from } : {}),
      ...(filter.to ? { to: filter.to } : {}),
      where,
    },
    page,
  );
};

const vmidOf = (target: Readonly<Record<string, unknown>> | null | undefined): number | null => {
  const v = target?.vmid;
  return typeof v === "number" && Number.isInteger(v) ? v : null;
};

/** Default repeated-read window in seconds (IP_AUDIT_READ_WINDOW_SEC, ADR-0085). */
export const DEFAULT_AUDIT_READ_WINDOW_SEC = 600;
/** Most distinct read keys the service remembers; the oldest is dropped first. */
export const AUDIT_READ_KEY_LIMIT = 5000;

export interface AuditServiceOptions {
  /** Seconds a successful read is not written again; 0 writes every read. */
  readonly readWindowSec?: number;
}

export const createAuditService = (
  store: RecordStorePort,
  clock: () => Date = () => new Date(),
  options: AuditServiceOptions = {},
): AuditService => {
  const windowMs = (options.readWindowSec ?? DEFAULT_AUDIT_READ_WINDOW_SEC) * 1000;
  // Last written row per read key (ADR-0085). In memory: one process (ADR-0012); a restart only
  // means one more row. Insertion order is write order, so the first key is the oldest.
  const lastRead = new Map<
    string,
    { readonly atMs: number; readonly entry: Promise<AuditEntry> }
  >();

  const write = (input: AuditInput, readAt?: Date): Promise<AuditEntry> =>
    store.append<AuditEntry>("audit", (prev) => {
      // A read already took the clock once to check the window; reuse that instant.
      const at = readAt ?? clock();
      const base: AuditBody = {
        id: newId("audit"),
        version: 1,
        createdAt: at,
        seq: prev ? prev.seq + 1 : 0,
        at,
        actor: input.actor,
        surface: input.surface,
        tool: input.tool,
        target: input.target ?? null,
        args: redact(input.args ?? {}),
        planId: input.planId ?? null,
        outcome: input.outcome,
        reason: input.reason ?? null,
        prevHash: prev?.hash ?? GENESIS_HASH,
        actorKey: actorKeyOf(input.actor),
        vmid: vmidOf(input.target),
        kind: input.kind,
        ...(input.via === undefined ? {} : { via: input.via }),
        ...(input.conversationId === undefined ? {} : { conversationId: input.conversationId }),
        ...(input.turnId === undefined ? {} : { turnId: input.turnId }),
        ...(input.authz === undefined ? {} : { authz: input.authz }),
        ...(input.guard === undefined ? {} : { guard: input.guard }),
      };
      return { ...base, hash: computeHash(base) };
    });

  return {
    record: (input) => {
      // A read's intent row (`allowed`, written before the operation runs) and its result row
      // (`succeeded`) are each collapsed on their own (ADR-0085). Refused and failed reads are not.
      const collapsible = input.outcome === "allowed" || input.outcome === "succeeded";
      if (input.kind !== "read" || !collapsible || windowMs <= 0) {
        return write(input);
      }
      const key = canonicalJson([
        actorKeyOf(input.actor),
        input.outcome,
        input.surface,
        input.via ?? null,
        input.tool,
        input.target ?? null,
        redact(input.args ?? {}),
      ]);
      const now = clock();
      const nowMs = now.getTime();
      const seen = lastRead.get(key);
      if (seen !== undefined && nowMs - seen.atMs < windowMs) return seen.entry;
      const entry = write(input, now);
      lastRead.delete(key);
      lastRead.set(key, { atMs: nowMs, entry });
      if (lastRead.size > AUDIT_READ_KEY_LIMIT) {
        const oldest = lastRead.keys().next().value;
        if (oldest !== undefined) lastRead.delete(oldest);
      }
      // A write that fails must not suppress the next attempt.
      entry.catch(() => {
        if (lastRead.get(key)?.entry === entry) lastRead.delete(key);
      });
      return entry;
    },

    async verify() {
      const entries: AuditEntry[] = [];
      let cursor: string | null = null;
      do {
        const page = await store.export("audit", cursor);
        entries.push(...(page.items as AuditEntry[]));
        cursor = page.nextCursor;
      } while (cursor !== null);
      return verifyChain(entries);
    },
  };
};
