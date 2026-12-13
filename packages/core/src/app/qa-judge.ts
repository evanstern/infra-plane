// Level-3 judge (research R7, ADR-0010): one judge call per open citation, through the same LLM
// provider port with purpose "judge", four calls at a time, under one deadline per answer.
// Citations still open at the deadline become "not-verified", with reason `call-failed` when
// their judge call failed before the deadline and `deadline` otherwise. A judge call that fails
// is not retried and gives no verdict: its chip stays "checking" until the deadline.
//
// The answer record is updated by compare-and-set after each verdict.
import type { AnswerRecord, Level3Reason, Level3Verdict } from "../domain/answer.js";
import { deriveProvenance } from "../domain/provenance.js";
import { isPortError } from "../ports/errors.js";
import type { LlmProviderPort } from "../ports/llm-provider.js";
import type { RecordStorePort } from "../ports/record-store.js";
import { buildJudgeMessages, parseJudgeVerdict } from "./qa-prompts.js";
import { getAnswerRecord } from "./qa-records.js";

export const JUDGE_DEADLINE_MS = 45_000;
export const JUDGE_CONCURRENCY = 4;
/** Token budget of one judge call. A reply of one word needs far less; a model that adds text needs room. */
export const JUDGE_MAX_TOKENS = 256;
/** Budget of the one retry after an empty reply: this, or 4 x the configured budget when larger. */
export const JUDGE_RETRY_MAX_TOKENS = 1024;
/** Longest reply prefix handed to `onUnparsed`. */
const UNPARSED_REPLY_CHARS = 300;
/** A timer can fire a hair before the clock reads the deadline. */
const DEADLINE_SLACK_MS = 5;

export interface JudgeVerdictEvent {
  readonly handle: string;
  readonly sentenceIndex: number;
  readonly level3: Exclude<Level3Verdict, "checking">;
  /** Why the citation is not verified; null for supported and unsupported. */
  readonly reason: Level3Reason | null;
}

/** A judge reply that gave no verdict (spec 090 D3). `reply` is at most the first 300 characters. */
export interface JudgeUnparsedEvent {
  readonly answerId: string;
  readonly sentenceIndex: number;
  readonly handle: string;
  readonly empty: boolean;
  readonly retried: boolean;
  readonly reply: string;
}

export interface JudgeDeps {
  readonly store: RecordStorePort;
  readonly llm: LlmProviderPort;
  readonly clock: () => Date;
  readonly deadlineMs?: number;
  readonly concurrency?: number;
  /** Token budget per judge call. Default `JUDGE_MAX_TOKENS`. */
  readonly maxTokens?: number;
  /** Called for each reply that could not be parsed. A throwing hook is ignored. */
  readonly onUnparsed?: (e: JudgeUnparsedEvent) => void;
}

/** The claim a citation supports: the sentence without its markers. */
const claimOf = (text: string): string =>
  text
    .replace(/\[S\d+\]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Judges every citation of `answer` that is still `checking` and closes level 3. Resolves with
 * the final record. Never rejects on a judge failure; a store failure rejects.
 */
export const judgeAnswer = async (
  deps: JudgeDeps,
  answer: AnswerRecord,
  onVerdict: (v: JudgeVerdictEvent) => void = () => undefined,
): Promise<AnswerRecord> => {
  const deadlineMs = deps.deadlineMs ?? JUDGE_DEADLINE_MS;
  const concurrency = Math.max(1, deps.concurrency ?? JUDGE_CONCURRENCY);
  let rec = answer;

  // Writes `mutate(rec)` with compare-and-set. A conflict means another writer bumped the
  // version; `mutate` is re-applied on top of the stored record, so a field this task does not
  // own keeps the other writer's value.
  const write = async (mutate: (r: AnswerRecord) => AnswerRecord): Promise<void> => {
    for (let attempt = 0; ; attempt++) {
      const next = { ...mutate(rec), version: rec.version + 1 };
      try {
        await deps.store.compareAndSet("answer", rec.id, rec.version, next);
        rec = next;
        return;
      } catch (e) {
        if (!isPortError(e, "VersionConflict") || attempt >= 3) throw e;
        const cur = await getAnswerRecord(deps.store, rec.id);
        if (!cur) throw e;
        rec = cur;
      }
    }
  };

  const setVerdict = (
    sentenceIndex: number,
    handle: string,
    level3: JudgeVerdictEvent["level3"],
    level3Reason: Level3Reason | null,
  ): Promise<void> =>
    write((r) => ({
      ...r,
      sentences: r.sentences.map((s) =>
        s.index === sentenceIndex
          ? {
              ...s,
              citations: s.citations.map((c) =>
                c.handle === handle ? { ...c, level3, level3Reason } : c,
              ),
            }
          : s,
      ),
    }));

  const open = rec.sentences.flatMap((s) =>
    s.citations
      .filter((c) => c.level3 === "checking")
      .map((c) => ({
        sentenceIndex: s.index,
        handle: c.handle,
        claim: claimOf(s.text),
        citations: new Set(s.citations.map((x) => x.handle)).size,
      })),
  );
  const chunkOf = new Map(rec.handles.map((h) => [h.handle, h.chunkText]));
  const deadline = new Date(deps.clock().getTime() + deadlineMs);

  // Verdict writes run one at a time, in the order they arrive.
  let chain: Promise<void> = Promise.resolve();
  let closed = false;
  const done = new Set<string>();
  // Jobs whose call threw before the deadline: at the deadline they settle as `call-failed`.
  const failed = new Set<string>();
  const key = (i: number, h: string) => `${i}:${h}`;
  const settle = (
    sentenceIndex: number,
    handle: string,
    level3: JudgeVerdictEvent["level3"],
    reason: Level3Reason | null,
  ) => {
    if (closed || done.has(key(sentenceIndex, handle))) return;
    done.add(key(sentenceIndex, handle));
    chain = chain.then(async () => {
      await setVerdict(sentenceIndex, handle, level3, reason);
      onVerdict({ handle, sentenceIndex, level3, reason });
    });
  };

  /** "failed": the call threw, so the citation gets no verdict and stays `checking` to the deadline. */
  const judgeOne = async (
    job: (typeof open)[number],
  ): Promise<{ level3: JudgeVerdictEvent["level3"]; reason: Level3Reason | null } | "failed"> => {
    const chunk = chunkOf.get(job.handle);
    if (!chunk) return { level3: "not-verified", reason: "missing-chunk" };
    try {
      const budget = deps.maxTokens ?? JUDGE_MAX_TOKENS;
      const shared = job.citations >= 2;
      const ask = (maxTokens: number) =>
        deps.llm.complete({
          purpose: "judge",
          messages: buildJudgeMessages(job.claim, chunk, { citations: job.citations }),
          maxTokens,
          deadline,
        });
      let reply = await ask(budget);
      let retried = false;
      // An empty reply is a reasoning model out of budget: ask once more with a larger one.
      if (reply.trim() === "") {
        retried = true;
        reply = await ask(Math.max(JUDGE_RETRY_MAX_TOKENS, budget * 4));
      }
      const level3 = parseJudgeVerdict(reply, { shared });
      if (level3 === "not-verified") {
        try {
          deps.onUnparsed?.({
            answerId: rec.id,
            sentenceIndex: job.sentenceIndex,
            handle: job.handle,
            empty: reply.trim() === "",
            retried,
            reply: reply.slice(0, UNPARSED_REPLY_CHARS),
          });
        } catch {
          // A failing hook must not break judging.
        }
      }
      return { level3, reason: level3 === "not-verified" ? "parse" : null };
    } catch {
      // Never retried; the chip waits for the deadline. A throw at the deadline is the deadline
      // aborting the call, not a failure of the call.
      if (deps.clock().getTime() < deadline.getTime() - DEADLINE_SLACK_MS) {
        failed.add(key(job.sentenceIndex, job.handle));
      }
      return "failed";
    }
  };

  let next = 0;
  const worker = async (): Promise<void> => {
    while (!closed) {
      const job = open[next++];
      if (!job) return;
      const verdict = await judgeOne(job);
      if (verdict !== "failed")
        settle(job.sentenceIndex, job.handle, verdict.level3, verdict.reason);
    }
  };
  const pool = Promise.all(Array.from({ length: Math.min(concurrency, open.length) }, worker)).then(
    () => "finished" as const,
  );
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<"deadline">((resolve) => {
    timer = setTimeout(() => resolve("deadline"), deadlineMs);
  });
  const startedAt = deps.clock().getTime();
  let raced = await Promise.race([pool, timeout]);
  // A citation whose judge call failed has no verdict: it waits out the deadline (spec edge case).
  if (raced === "finished" && done.size < open.length) raced = await timeout;
  clearTimeout(timer);
  // Calls abort at the same deadline, so the pool can win the race by a hair: the clock decides.
  const outcome =
    raced === "finished" && deps.clock().getTime() - startedAt >= deadlineMs ? "deadline" : raced;

  if (outcome === "deadline") {
    // Verdicts already queued stay; everything still open becomes not-verified.
    for (const job of open) {
      const reason = failed.has(key(job.sentenceIndex, job.handle)) ? "call-failed" : "deadline";
      settle(job.sentenceIndex, job.handle, "not-verified", reason);
    }
  }
  closed = true;
  await chain;
  // Provenance settles once every verdict is in (spec 069 D2): a sentence whose only live
  // citation was ruled unsupported falls back to documented, or to none.
  await write((r) => ({
    ...r,
    sentences: r.sentences.map((s) => ({
      ...s,
      provenance: deriveProvenance(
        { ...s, inferred: s.provenance === "inferred" && !s.disagreement },
        r.handles,
      ),
    })),
    level3: outcome === "deadline" ? "deadline" : "finished",
    finishedAt: deps.clock().toISOString(),
  }));
  return rec;
};
