# Implementation Plan: Core Q&A robustness

**Branch**: `task-23-core-qa-robustness` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

## Summary

Four core fixes in the Q&A modules: close the model stream on every exit, parse answer records
on read, make judge retries re-apply only the judge's own fields with the injected clock, and
share one paging helper while clearing Biome warnings. Core only.

## Technical Context

**Language/Version**: TypeScript, Node 26 (ADR-0012)

**Primary Dependencies**: zod (present); none new

**Testing**: vitest — `packages/core/test/qa*.test.ts` (existing harness `makeQa`, the scripted
LLM fake, the in-memory record store)

**Project Type**: `packages/core` only

**Constraints**: runbook footprint — `packages/core/src/app/{qa,qa-judge,qa-recover,qa-review}.ts`,
`packages/core/src/domain/answer.ts`, one new helper module, core tests, a spec 007 note

## Constitution Check

Checked against `.specify/memory/constitution.md` v1.0.0.

- **I. No site-specific or personal data**: PASS.
- **II. Ports and adapters**: PASS. No port change; the record store port is used as is.
- **III. Gate every write at the tool**: PASS. No new write path.
- **IV. Cite or abstain**: PASS. Verdict writes become safer.
- **V. Vertical slices, done in full**: PASS.

Post-design re-check: PASS.

## Design

- **Stream cleanup (`qa.ts`)**: track `finished` (set when `step.done` or after the no-support
  `return()`). Wrap the loop in `try { … } finally { if (!finished) await chunks.return({ stopReason: "stop" }).catch(() => undefined) }`
  inside the existing `try/catch` that sets `streamError`. The no-support path keeps its own
  `return()` and sets `finished`.
  - Test seam: `send` swallows emit errors, and a real async generator that throws is already
    closed. Use a hand-rolled stream object injected as the LLM's `stream()` result: `next()`
    yields one chunk, then rejects; `return()` counts its calls (and, in one test, throws). Do the
    same for the no-support case with a chunk holding `NO_SUPPORTED_ANSWER`.
- **Parse on read (`domain/answer.ts`)**: export
  `parseAnswerRecord(raw: unknown): AnswerRecord` = `answerRecordSchema.safeParse`; on failure throw
  `new Error(\`answer record ${id} failed its schema: ${issues}\`)`, with the id read from `raw`
  when present. Apply it at every `get<AnswerRecord>`/`query<AnswerRecord>` result in
  `qa.ts`, `qa-review.ts`, `qa-recover.ts` and `qa-judge.ts`. Drop the `a.cutOff === true`
  workaround in `qa-review.ts`.
- **Paging (`packages/core/src/app/qa-records.ts`, new)**:
  `pageAnswers(store, where): Promise<AnswerRecord[]>` pages with limit 100 and parses each item.
  `qa.ts` `loadEarlier`, `qa-review.ts` `getConversation` (keep its `ANSWER_PAGE_SIZE` by taking
  an optional limit) and `qa-recover.ts` use it. Recovery passes an `onInvalid` callback (or a
  non-throwing mode) so it skips and counts invalid records; every other caller throws.
- **Recovery result**: `QaRecovery` gains `invalid: number`. `apps/server/src/index.ts` adds it
  to its existing start-up log line (one-line footprint addition beyond the runbook's list). Also export `getAnswerRecord(reader, id)` that
  parses a `get` result, usable with the store and a transaction.
- **Judge (`qa-judge.ts`)**: on `VersionConflict`, set `rec = parseAnswerRecord(cur)` and loop,
  so `mutate` applies to the stored record. Replace `Date.now()` with `deps.clock().getTime()`
  for `startedAt` and the outcome check. The tests' clock is real time, so behaviour is unchanged;
  a frozen clock never forces `deadline` (the race result stands).
- **Biome**: fix the two `useOptionalChain` warnings in `qa-recover.ts`; run
  `pnpm exec biome lint packages/core/src/app` and clear any other warning in the Q&A files.
- **Spec 007 note**: dated note in `specs/007-cited-qa/data-model.md` beside the schema version:
  records are parsed on read; added fields default; the version stays 1.

## Project Structure

```text
packages/core/src/domain/answer.ts
packages/core/src/app/qa-records.ts (new)
packages/core/src/app/{qa,qa-judge,qa-recover,qa-review}.ts
packages/core/test/*.test.ts
apps/server/src/index.ts (one log line)
specs/007-cited-qa/data-model.md (note)
```

## Complexity Tracking

None.
