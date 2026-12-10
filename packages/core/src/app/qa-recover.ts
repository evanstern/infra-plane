// Start-up sweep for cited Q&A (data-model.md, "Lifecycle"). Slice 1's restart rule: record the
// outcome as known and never retry.
//   - An answer still `streaming` becomes `failed`, and its conversation is freed.
//   - An answer with `level3: running` becomes `deadline`, whatever its age: no judge survives a
//     restart, so no run is still in flight.
// In both cases open (`checking`) citations become `not-verified` with reason `interrupted`.
import type { AnswerRecord, ConversationRecord } from "../domain/answer.js";
import { isPortError } from "../ports/errors.js";
import type { RecordStorePort } from "../ports/record-store.js";
import type { AuditService } from "./audit-service.js";

export interface QaRecoverOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  /** When given, each recovered answer writes one `qa.recover` entry (actor system). */
  readonly audit?: AuditService;
}

export interface QaRecovery {
  /** Streaming answers closed as `failed`. */
  readonly failed: number;
  /** Level-3 runs closed as `deadline`. */
  readonly deadline: number;
}

/** Open citations become `not-verified` / `interrupted`; every other verdict is kept. */
const settleChecking = (sentences: AnswerRecord["sentences"]): AnswerRecord["sentences"] =>
  sentences.map((s) => ({
    ...s,
    citations: s.citations.map((c) =>
      c.level3 === "checking"
        ? { ...c, level3: "not-verified" as const, level3Reason: "interrupted" as const }
        : c,
    ),
  }));

const pageAll = async (store: RecordStorePort, where: Record<string, string>) => {
  const out: AnswerRecord[] = [];
  let cursor: string | undefined;
  do {
    const page = await store.query<AnswerRecord>(
      "answer",
      { where },
      cursor === undefined ? { limit: 100 } : { limit: 100, cursor },
    );
    out.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor !== undefined);
  return out;
};

export const recoverQa = async (opts: QaRecoverOptions): Promise<QaRecovery> => {
  const { store, clock } = opts;
  let failed = 0;
  let deadline = 0;

  for (const stale of await pageAll(store, { state: "streaming" })) {
    const done = await store
      .transact(async (tx) => {
        const cur = await tx.get<AnswerRecord>("answer", stale.id);
        if (!cur || cur.state !== "streaming") return false;
        await tx.compareAndSet("answer", cur.id, cur.version, {
          ...cur,
          version: cur.version + 1,
          state: "failed",
          level3: "finished",
          finishedAt: clock().toISOString(),
          sentences: settleChecking(cur.sentences),
        });
        const conv = await tx.get<ConversationRecord>("conversation", cur.conversationId);
        if (conv && conv.runningAnswerId === cur.id) {
          await tx.compareAndSet("conversation", conv.id, conv.version, {
            ...conv,
            version: conv.version + 1,
            runningAnswerId: null,
          });
        }
        return true;
      })
      .catch((e: unknown) => {
        if (isPortError(e, "VersionConflict")) return false;
        throw e;
      });
    if (!done) continue;
    failed++;
    await opts.audit?.record({
      actor: { kind: "system" },
      surface: "system",
      tool: "qa.recover",
      target: { answerId: stale.id },
      outcome: "unknown",
      reason: "restarted while the answer was streaming",
    });
  }

  for (const stale of await pageAll(store, { level3: "running" })) {
    const done = await store
      .transact(async (tx) => {
        const cur = await tx.get<AnswerRecord>("answer", stale.id);
        if (!cur || cur.level3 !== "running") return false;
        await tx.compareAndSet("answer", cur.id, cur.version, {
          ...cur,
          version: cur.version + 1,
          level3: "deadline",
          finishedAt: clock().toISOString(),
          sentences: settleChecking(cur.sentences),
        });
        return true;
      })
      .catch((e: unknown) => {
        if (isPortError(e, "VersionConflict")) return false;
        throw e;
      });
    if (!done) continue;
    deadline++;
    await opts.audit?.record({
      actor: { kind: "system" },
      surface: "system",
      tool: "qa.recover",
      target: { answerId: stale.id },
      outcome: "unknown",
      reason: "restarted while level 3 was running",
    });
  }
  return { failed, deadline };
};
