// Level-3 judge (research R7, ADR-0010): one judge call per open citation, through the same LLM
// provider port with purpose "judge", four calls at a time, under one deadline per answer.
// Citations still open at the deadline become "not-verified". A judge call that fails is not
// retried and gives no verdict: its chip stays "checking" until the deadline.
//
// The answer record is updated by compare-and-set after each verdict.
import type { AnswerRecord, Level3Verdict } from "../domain/answer.js";
import { isPortError } from "../ports/errors.js";
import type { LlmProviderPort } from "../ports/llm-provider.js";
import type { RecordStorePort } from "../ports/record-store.js";
import { buildJudgeMessages, parseJudgeVerdict } from "./qa-prompts.js";

export const JUDGE_DEADLINE_MS = 45_000;
export const JUDGE_CONCURRENCY = 4;
const JUDGE_MAX_TOKENS = 8;

export interface JudgeVerdictEvent {
  readonly handle: string;
  readonly sentenceIndex: number;
  readonly level3: Exclude<Level3Verdict, "checking">;
}

export interface JudgeDeps {
  readonly store: RecordStorePort;
  readonly llm: LlmProviderPort;
  readonly clock: () => Date;
  readonly deadlineMs?: number;
  readonly concurrency?: number;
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
  // version; the fields this task owns are re-applied on top of the stored version.
  const write = async (mutate: (r: AnswerRecord) => AnswerRecord): Promise<void> => {
    for (let attempt = 0; ; attempt++) {
      const next = { ...mutate(rec), version: rec.version + 1 };
      try {
        await deps.store.compareAndSet("answer", rec.id, rec.version, next);
        rec = next;
        return;
      } catch (e) {
        if (!isPortError(e, "VersionConflict") || attempt >= 3) throw e;
        const cur = await deps.store.get<AnswerRecord>("answer", rec.id);
        if (!cur) throw e;
        rec = { ...rec, version: cur.version };
      }
    }
  };

  const setVerdict = (
    sentenceIndex: number,
    handle: string,
    level3: JudgeVerdictEvent["level3"],
  ): Promise<void> =>
    write((r) => ({
      ...r,
      sentences: r.sentences.map((s) =>
        s.index === sentenceIndex
          ? {
              ...s,
              citations: s.citations.map((c) => (c.handle === handle ? { ...c, level3 } : c)),
            }
          : s,
      ),
    }));

  const open = rec.sentences.flatMap((s) =>
    s.citations
      .filter((c) => c.level3 === "checking")
      .map((c) => ({ sentenceIndex: s.index, handle: c.handle, claim: claimOf(s.text) })),
  );
  const chunkOf = new Map(rec.handles.map((h) => [h.handle, h.chunkText]));
  const deadline = new Date(deps.clock().getTime() + deadlineMs);

  // Verdict writes run one at a time, in the order they arrive.
  let chain: Promise<void> = Promise.resolve();
  let closed = false;
  const done = new Set<string>();
  const key = (i: number, h: string) => `${i}:${h}`;
  const settle = (sentenceIndex: number, handle: string, level3: JudgeVerdictEvent["level3"]) => {
    if (closed || done.has(key(sentenceIndex, handle))) return;
    done.add(key(sentenceIndex, handle));
    chain = chain.then(async () => {
      await setVerdict(sentenceIndex, handle, level3);
      onVerdict({ handle, sentenceIndex, level3 });
    });
  };

  /** Null: the call failed, so the citation gets no verdict and stays `checking` to the deadline. */
  const judgeOne = async (
    job: (typeof open)[number],
  ): Promise<JudgeVerdictEvent["level3"] | null> => {
    const chunk = chunkOf.get(job.handle);
    if (!chunk) return "not-verified";
    try {
      const reply = await deps.llm.complete({
        purpose: "judge",
        messages: buildJudgeMessages(job.claim, chunk),
        maxTokens: JUDGE_MAX_TOKENS,
        deadline,
      });
      return parseJudgeVerdict(reply);
    } catch {
      // Unreachable or failed: never retried; the chip waits for the deadline.
      return null;
    }
  };

  let next = 0;
  const worker = async (): Promise<void> => {
    while (!closed) {
      const job = open[next++];
      if (!job) return;
      const verdict = await judgeOne(job);
      if (verdict !== null) settle(job.sentenceIndex, job.handle, verdict);
    }
  };
  const pool = Promise.all(Array.from({ length: Math.min(concurrency, open.length) }, worker)).then(
    () => "finished" as const,
  );
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<"deadline">((resolve) => {
    timer = setTimeout(() => resolve("deadline"), deadlineMs);
  });
  const startedAt = Date.now();
  let raced = await Promise.race([pool, timeout]);
  // A citation whose judge call failed has no verdict: it waits out the deadline (spec edge case).
  if (raced === "finished" && done.size < open.length) raced = await timeout;
  clearTimeout(timer);
  // Calls abort at the same deadline, so the pool can win the race by a hair: the clock decides.
  const outcome = raced === "finished" && Date.now() - startedAt >= deadlineMs ? "deadline" : raced;

  if (outcome === "deadline") {
    // Verdicts already queued stay; everything still open becomes not-verified.
    for (const job of open) settle(job.sentenceIndex, job.handle, "not-verified");
  }
  closed = true;
  await chain;
  await write((r) => ({
    ...r,
    level3: outcome === "deadline" ? "deadline" : "finished",
    finishedAt: deps.clock().toISOString(),
  }));
  return rec;
};
