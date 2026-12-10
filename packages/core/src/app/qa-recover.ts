// Start-up sweep for cited Q&A (data-model.md, "Lifecycle"). Slice 1's restart rule: record the
// outcome as known and never retry.
//   - An answer still `streaming` becomes `failed`, and its conversation is freed.
//   - An answer with `level3: running` older than the judge deadline becomes `deadline`, and its
//     open citations become `not-verified`.
// "Older" is measured from the record's createdAt: the record holds no later timestamp for the
// moment level 3 began.
import type { AnswerRecord, ConversationRecord } from "../domain/answer.js";
import { isPortError } from "../ports/errors.js";
import type { RecordStorePort } from "../ports/record-store.js";
import type { AuditService } from "./audit-service.js";
import { JUDGE_DEADLINE_MS } from "./qa-judge.js";

export interface QaRecoverOptions {
  readonly store: RecordStorePort;
  readonly clock: () => Date;
  /** When given, each recovered answer writes one `qa.recover` entry (actor system). */
  readonly audit?: AuditService;
  readonly judgeDeadlineMs?: number;
}

export interface QaRecovery {
  /** Streaming answers closed as `failed`. */
  readonly failed: number;
  /** Stale level-3 runs closed as `deadline`. */
  readonly deadline: number;
}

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
  const judgeMs = opts.judgeDeadlineMs ?? JUDGE_DEADLINE_MS;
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
    if (clock().getTime() - stale.createdAt.getTime() < judgeMs) continue;
    const done = await store
      .transact(async (tx) => {
        const cur = await tx.get<AnswerRecord>("answer", stale.id);
        if (!cur || cur.level3 !== "running") return false;
        await tx.compareAndSet("answer", cur.id, cur.version, {
          ...cur,
          version: cur.version + 1,
          level3: "deadline",
          finishedAt: clock().toISOString(),
          sentences: cur.sentences.map((s) => ({
            ...s,
            citations: s.citations.map((c) =>
              c.level3 === "checking"
                ? { ...c, level3: "not-verified" as const, level3Reason: "interrupted" as const }
                : c,
            ),
          })),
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
