---
id: TASK-23
title: >-
  Core Q&A robustness: close the model stream on throw, enforce the answer
  schema, fix judge writes
status: Done
assignee: []
created_date: '2026-12-10T03:29:00Z'
updated_date: '2026-12-10T05:01:00Z'
labels:
  - debt
  - cited-qa
dependencies:
  - TASK-16
  - TASK-17
  - TASK-21
priority: medium
ordinal: 22000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Findings F12, F13, F23, F26a and F26b. chunks.return() runs only on the noSupport path (packages/core/src/app/qa.ts:540). answerRecordSchema is never parsed at runtime and cutOff was added at version 1 (packages/core/src/domain/answer.ts:7; workaround at packages/core/src/app/qa-review.ts:137). The judge retry write overwrites the whole record and mixes real time with the injected clock (packages/core/src/app/qa-judge.ts:51, :141). Biome useOptionalChain warnings (packages/core/src/app/qa-recover.ts:54, :93). Paging written three times (packages/core/src/app/qa-review.ts:163). Shares files with the judge and level-3 cards, hence the dependencies.

Source: refactor triage of TASK-13 (range 84af032..b26bd55). Report: docs/reviews/team-review-gifted-chatelet-d35479-2026-12-10-03-06-34.md. Triage record: docs/reviews/refactor-triage-gifted-chatelet-d35479-2026-12-10-03-06-34.md.

Spec: specs/018-core-qa-robustness
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The answer loop returns the generator on any exit; a test covers mid-stream early stop and a throw
- [x] #2 Answer records are parsed on read with defaults applied, or the version is bumped with a note
- [x] #3 The judge retry reapplies only its own fields and uses the injected clock
- [x] #4 No Biome warnings in the Q&A files; one shared pageAll helper
- [x] #5 Spec phase: Stream cleanup and parse on read (US1, US2)
- [x] #6 Spec phase: Judge writes, lint, notes (US3, US4)
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Claimed 2026-12-10 by the Q&A debt sweep (docs/design/qa-debt-sweep-2026-12-10-runbook.md), Lane 3. Worktree nested under the session worktree.

Advisor: phase=unscheduled-spec-018-019-review served=claude-fable-5-2 outcome=adopted
Spec 018 amended before dispatch: recovery skips and counts schema-invalid records (other reads throw), server start-up log reports the count (apps/server/src/index.ts, one line beyond the runbook footprint); hand-rolled stream seam for the cleanup tests; frozen-clock behaviour stated; orchestrator e2e added (T010). New helper module qa-records.ts. The PR opens only after TASK-25 merges, to hold the lane's merge order.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch 1 = phase 1, T001-T004 (~120k tokens). Commits 3428a44, 1b359e2, 018c6ab (runbook biome format; identical to main's 2554d48 fix). Red runs: T001 2 of 4 failed (throw after start, throwing return()); the no-support and normal-end tests passed already (characterization). T003 5 of 7 failed. Round-trip passed with no schema change. Deviations: qa-judge.ts's single get goes through getAnswerRecord (FR-002 covers every qa*.ts read); recovery counts invalid once per record id across both queries; the throw test uses a rejecting next() (plan seam).

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch 2 = phase 2, T005-T009 (~84k tokens). Commits b5906b9, d311558. Red run: qa-judge.test.ts 2 failed before the fix (conflicting writer's state overwritten; deadline not decided by the injected clock). pnpm check exit 0 (967 passed, 4 skipped); biome lint of packages/core/src/app shows no warnings. Process note: the T005-T006 ticks and the qa-recover.ts change landed in d311558, not b5906b9.

Orchestrator gates: pnpm check exit 0 (967 passed, 4 skipped), deny-list clean, e2e light 12/12 and dark 12/12 on a fresh demo stack (every server read now parses). T010 ticked.

spec-bridge sync: Stream cleanup and parse on read (US1, US2): 4/4 · Judge writes, lint, notes (US3, US4): 6/6 — status In Progress → Done
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
All spec tasks complete (Stream cleanup and parse on read (US1, US2): 4/4 · Judge writes, lint, notes (US3, US4): 6/6). Derived Done by spec-bridge sync.
<!-- SECTION:FINAL_SUMMARY:END -->
