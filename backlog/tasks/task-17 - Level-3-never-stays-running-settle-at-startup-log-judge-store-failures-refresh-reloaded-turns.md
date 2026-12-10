---
id: TASK-17
title: >-
  Level 3 never stays running: settle at startup, log judge store failures,
  refresh reloaded turns
status: Done
assignee: []
created_date: '2026-12-10T03:29:00Z'
updated_date: '2026-12-10T04:14:00Z'
labels:
  - debt
  - cited-qa
dependencies:
  - TASK-16
priority: high
ordinal: 16000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Findings F2 and F3. A judge store failure is swallowed with no log (packages/core/src/app/qa.ts:592). The startup sweep skips answers younger than 45 s although nothing in a fresh process judges them (packages/core/src/app/qa-recover.ts:89); data-model.md specifies this gap. In the UI, a reloaded turn stored as streaming or with checking chips never refreshes (apps/web/app/lib/qa-review.ts:79).

Source: refactor triage of TASK-13 (range 84af032..b26bd55). Report: docs/reviews/team-review-gifted-chatelet-d35479-2026-12-10-03-06-34.md. Triage record: docs/reviews/refactor-triage-gifted-chatelet-d35479-2026-12-10-03-06-34.md.

Spec: specs/012-level3-settle
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Startup recovery settles every running level-3 answer regardless of age; data-model.md is amended
- [x] #2 A judge store failure is logged without secrets or text
- [x] #3 A reloaded page polls an answer while any chip shows checking or the turn is streaming, and stops when final
- [x] #4 Tests cover the young-answer restart and the reload poll
- [x] #5 Spec phase: User Story 1 - A restart settles every open answer (Priority: P1)
- [x] #6 Spec phase: User Story 2 - A judge store failure is visible (Priority: P2)
- [x] #7 Spec phase: User Story 3 - A reloaded page catches up (Priority: P1)
- [x] #8 Spec phase: Polish & Cross-Cutting Concerns
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Claimed 2026-12-10 by the Q&A debt sweep (docs/design/qa-debt-sweep-2026-12-10-runbook.md), Lane 1. Worktree nested under the session worktree.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch 1 = phases 1-2 (recorded grouping: core-side, small). Commits 428e138, 5a910a1. Sweep has no age gate; one settleChecking helper marks open citations not-verified/interrupted for running and streaming answers. onJudgeError({answerId, code}) is wired to one console.error line in apps/server/src/app.ts. pnpm check green.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch 2 = phases 3-4 T005-T008 (recorded grouping). Commits ecee59d, 745affb. The implementer did not run the polling tests red first. The orchestrator checked afterwards: with the four web source files reverted to ecee59d^, all 3 new polling tests fail; restored, 10/10 pass. Data-model start-up sweep amendment note appended.

Orchestrator gates: pnpm check exit 0; deny-list and check-compose clean; e2e on a fresh demo stack, light 12 passed and dark 12 passed.

spec-bridge sync: User Story 1 - A restart settles every open answer (Priority: P1): 2/2 · User Story 2 - A judge store failure is visible (Priority: P2): 2/2 · User Story 3 - A reloaded page catches up (Priority: P1): 2/2 · Polish & Cross-Cutting Concerns: 3/3 — status In Progress → Done
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
All spec tasks complete (User Story 1 - A restart settles every open answer (Priority: P1): 2/2 · User Story 2 - A judge store failure is visible (Priority: P2): 2/2 · User Story 3 - A reloaded page catches up (Priority: P1): 2/2 · Polish & Cross-Cutting Concerns: 3/3). Derived Done by spec-bridge sync.
<!-- SECTION:FINAL_SUMMARY:END -->
