# Implementation Plan: Retrieval budget

**Branch**: `task-24-retrieval-budget` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

## Summary

Reserve up to 4 chunk slots for live state (OC-3), record what the budget skips on the answer
record, drop new chunks that duplicate a carried chunk, and test the live-wins prompt rule. Core
only.

## Technical Context

**Language/Version**: TypeScript, Node 26 (ADR-0012)

**Primary Dependencies**: none new

**Testing**: vitest — `packages/core/test/handles.test.ts` (or the existing allocation test
file), `packages/core/test/qa*.test.ts` with the `makeQa` harness and the scripted LLM fake

**Project Type**: `packages/core` only

**Constraints**: runbook footprint — `packages/core/src/app/qa.ts`,
`packages/core/src/domain/{chunk,handles}.ts`; plus `packages/core/src/domain/answer.ts` for the
new field (footprint addition) and spec 007 notes

## Constitution Check

Checked against `.specify/memory/constitution.md` v1.0.0.

- **I. No site-specific or personal data**: PASS. Test data uses placeholders.
- **II. Ports and adapters**: PASS. No port change.
- **III. Gate every write at the tool**: PASS. No new write path.
- **IV. Cite or abstain**: PASS. Live state is no longer dropped silently (FR-013).
- **V. Vertical slices, done in full**: PASS.

Post-design re-check: PASS.

## Design

- **`domain/handles.ts`**:
  - Export `LIVE_RESERVE = 4`.
  - Constrain `N extends { kind: "document" | "live" }` (or take an `isLive(n)` callback, if the
    generic constraint breaks a caller).
  - After computing `room`: `reserve = min(LIVE_RESERVE, room, liveCount)`. Pick the first
    `reserve` live chunks in rank order, then fill `room - picked` from the remaining chunks in
    rank order. `added` keeps input order across both picks; handles are numbered in that order.
    `skipped` is every chunk not picked, in input order.
  - When live chunks already rank inside `room`, the result equals the old one (US1.3).
- **`domain/answer.ts`**: add
  `budgetSkipped: z.array(z.object({ source: z.string(), itemId: z.string(), kind: z.enum(["document","live"]) })).default([])`
  to `answerRecordSchema`. Add `budgetSkipped: []` wherever a new answer record is built.
- **`app/qa.ts`**:
  - Before `allocateHandles`, remove from `q.chunks` any chunk whose `(source, itemId, text)`
    equals a carried handle's `(source, itemId, chunkText)`.
  - After allocation, compute `budgetSkipped` from `alloc.skipped`: one entry per distinct
    `(source, itemId)`, in rank order. Write it in the record patch with the handles, so it lands
    on every exit path that stores the record after allocation.
- **Live-wins test**: script a turn whose document source returns "vm-1 has 4 GB" and whose live
  source returns "vm-1 has 8 GB". Capture the `messages` passed to the fake LLM's `stream`.
  Assert the system rule text from `qa-prompts.ts` is present, and both chunks appear with their
  `live` and `document` labels.
- **Spec 007 notes**: "Amended 2026-12-10 by spec 021 (TASK-24)" after FR-013 in `spec.md`, and
  beside the answer record in `data-model.md`.

## Project Structure

```text
packages/core/src/domain/handles.ts
packages/core/src/domain/answer.ts
packages/core/src/app/qa.ts
packages/core/test/*.test.ts
specs/007-cited-qa/spec.md, data-model.md (notes)
```

## Complexity Tracking

None.
