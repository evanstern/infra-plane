import {
  type Actor,
  type AuditBody,
  type AuditEntry,
  type AuditOutcome,
  type AuditSurface,
  type AuditVia,
  actorKeyOf,
  type ChainResult,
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
  /** Set by the chat tool loop (ADR-0023); written, and hashed, only when present. */
  readonly via?: AuditVia;
  readonly conversationId?: string;
  readonly turnId?: string;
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

export const createAuditService = (
  store: RecordStorePort,
  clock: () => Date = () => new Date(),
): AuditService => ({
  record: (input) =>
    store.append<AuditEntry>("audit", (prev) => {
      const at = clock();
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
        ...(input.via === undefined ? {} : { via: input.via }),
        ...(input.conversationId === undefined ? {} : { conversationId: input.conversationId }),
        ...(input.turnId === undefined ? {} : { turnId: input.turnId }),
      };
      return { ...base, hash: computeHash(base) };
    }),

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
});
