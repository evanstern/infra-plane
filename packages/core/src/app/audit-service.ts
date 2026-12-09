import {
  type Actor,
  type AuditBody,
  type AuditEntry,
  type AuditOutcome,
  type AuditSurface,
  type ChainResult,
  computeHash,
  GENESIS_HASH,
  verifyChain,
} from "../domain/audit.js";
import { newId } from "../domain/ids.js";
import { redact } from "../domain/redact.js";
import type { RecordStorePort } from "../ports/record-store.js";

export interface AuditInput {
  readonly actor: Actor;
  readonly surface: AuditSurface;
  readonly tool: string;
  readonly target?: Readonly<Record<string, unknown>> | null;
  readonly args?: unknown;
  readonly planId?: string | null;
  readonly outcome: AuditOutcome;
  readonly reason?: string | null;
}

export interface AuditService {
  record(input: AuditInput): Promise<AuditEntry>;
  verify(): Promise<ChainResult>;
}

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
