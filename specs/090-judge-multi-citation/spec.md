# Feature spec: Citation judge, sentences with several citations

**Task:** TASK-113 · **Spec:** 090 · **Created:** 2026-12-12 · **Status:** ready to build

## Why

Live testing in production found that the level-3 judge (ADR-0010, `packages/core/src/app/qa-judge.ts`)
gives wrong verdicts when one sentence cites several readings:

- A sentence made one claim about six VMs and cited six tool readings, one per VM. Each judge call
  saw the whole sentence and one excerpt. No excerpt supports a claim about all six VMs, so one
  citation came back unsupported and five came back not-verified with reason `parse`.
- A sentence with two citations, where each citation supports one half, got unsupported on both.

The answers were correct. The chips told the operator they were not.

## What changes

### D1. A citation in a sentence with several citations is judged as one part of the claim

- A sentence with one citation is judged as today: the excerpt must support the whole claim.
- A sentence with two or more citations is judged per citation with a **shared-claim prompt**. The
  judge is told that the claim cites N excerpts together and that it sees one of them. It answers:
  - **SUPPORTED** when the excerpt supports at least one part of the claim and contradicts none of it;
  - **UNSUPPORTED** when the excerpt supports no part of the claim, or contradicts part of it.
- In shared-claim mode a PARTIAL reply counts as supported, because supporting a part is the
  question asked. In single mode PARTIAL stays unsupported (today's rule).
- Still one judge call per citation (ADR-0010's cost model and the chip-per-citation display hold).
  The concurrency, deadline and compare-and-set rules are unchanged.
- This refines what level 3 checks for a multi-citation sentence; it does not change ADR-0010's
  decision (one judge call per citation, run in the background). The rule is documented next to
  the judge settings in `docs/deploy.md`.

### D2. Empty replies get one retry with a larger budget

- The OpenAI-compatible adapter returns an empty string when the gateway sends no content, which is
  what a reasoning model does when its thinking uses up the token budget (`JUDGE_MAX_TOKENS` = 256).
- An empty judge reply is retried **once**, before the deadline, with `JUDGE_RETRY_MAX_TOKENS`
  (1024, or 4 x the configured budget when that is larger). A second empty or unparseable reply is
  `not-verified` with reason `parse`, as today.
- A non-empty reply that cannot be parsed is not retried.
- A judge call that throws is still never retried (spec 007 rule).

### D3. Unparseable replies are logged

- `judgeAnswer` takes an optional `onUnparsed` hook:
  `{ answerId, sentenceIndex, handle, empty: boolean, retried: boolean, reply: string }`, where
  `reply` is at most the first 300 characters.
- `QaOptions` gains `onJudgeUnparsed`, passed through; `apps/server/src/app.ts` wires it to
  `console.warn` beside `onJudgeError`, one line per reply: answer id, handle, `empty` or the
  JSON-escaped reply prefix.
- The reply is model output about cited excerpts. It can contain fragments of tool results, which
  are already in the answer record; it never contains secrets the record does not already hold.
  A hook that throws never breaks judging.

### D4. The cause of the five parse verdicts

The replies were not kept, so the cause cannot be proven from the record. Evidence in the code:
the adapter maps a reply with null content (budget exhausted) to `""`, and `parseJudgeVerdict("")`
is `not-verified`; the excerpts were raw JSON tool results and the claim spanned six VMs, which
invites a reasoning model to think past 256 tokens. The card records this as the **probable cause**,
and D3's log line confirms or rules it out on the next production run.

## Acceptance (from the card)

1. A correct sentence that cites several readings, each supporting one part of the claim, shows no
   unsupported and no not-verified citation.
2. A test reproduces the live case: one sentence about six VMs citing six single-VM readings.
3. A citation that supports no part of its sentence is still unsupported (single and shared mode).
4. An unparseable judge reply is logged, and the cause of the five parse verdicts is recorded on
   the card.

## Edge cases

- The same handle cited twice in one sentence counts once toward N.
- A sentence whose other citations are all already settled (level 1/2 rejected, not `checking`)
  still uses shared mode when it has two or more citations in total.
- A missing chunk stays `not-verified` / `missing-chunk`, with no call.
- The retry in D2 respects the deadline: if the deadline passes during the retry, the citation
  settles by the deadline rule.

## Out of scope

- A sentence that compares one reading with something said earlier in the answer ("the most recent
  reading is the one above") and cites one excerpt. The excerpt alone does not carry the comparison;
  that is a prompt-side rule for the answering model and is noted as a follow-up on the card.
- Keeping judge replies on the answer record.
