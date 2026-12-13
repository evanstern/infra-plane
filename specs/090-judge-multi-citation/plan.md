# Plan: Citation judge, sentences with several citations

**Task:** TASK-113 · **Spec:** [spec.md](spec.md)

## Files

- `packages/core/src/app/qa-prompts.ts`: `JUDGE_SHARED_SYSTEM_PROMPT` (with one example of a
  two-citation sentence supported in parts and one of an excerpt that supports no part);
  `buildJudgeMessages(claim, chunk, { citations: n })` picks the shared prompt when n >= 2 and
  says "This claim cites n excerpts together; you see one." in the user message;
  `parseJudgeVerdict(reply, { shared })` maps PARTIAL to supported in shared mode.
- `packages/core/src/app/qa-judge.ts`: per job, `citations` = distinct handles in the sentence;
  empty reply retry (D2) with `JUDGE_RETRY_MAX_TOKENS`; `onUnparsed` dep (D3), wrapped in
  try/catch.
- `packages/core/src/app/qa.ts`: `onJudgeUnparsed` option passed to `judgeAnswer` with the answer id.
- `apps/server/src/app.ts`: wire `onJudgeUnparsed` to `console.warn`.
- `packages/llm-fake`: if the fake judge cannot express shared-mode replies, extend its scripted
  replies; do not change existing defaults other tests rely on.
- `docs/deploy.md`: a short paragraph by the judge budget setting on shared-claim judging, the
  empty-reply retry and the warn log line.

## Tests (first)

- `packages/core/test/qa-judge.test.ts`:
  - the live case: a sentence about six VMs citing six single-VM readings; a fake judge that answers
    PARTIAL (or SUPPORTED) in shared mode for each excerpt → six supported, none not-verified;
  - two citations each supporting one half → both supported;
  - shared mode, an excerpt that supports no part → unsupported; single mode PARTIAL → unsupported;
  - the shared prompt is sent only when the sentence has >= 2 distinct citations (assert on messages);
  - empty reply then SUPPORTED on retry with the larger budget → supported, budget asserted;
  - empty twice → not-verified/parse, `onUnparsed` called with empty=true, retried=true;
  - non-empty garbage → not-verified/parse, no retry, `onUnparsed` with reply prefix <= 300 chars;
  - a throwing `onUnparsed` does not break judging;
  - retry past the deadline settles by the deadline rule.
- `packages/core/test/qa-prompts*.test.ts`: parse rules for shared mode.
- Existing judge replay and qa tests stay green.
