---
id: TASK-17
title: >-
  Level 3 never stays running: settle at startup, log judge store failures,
  refresh reloaded turns
status: In Progress
assignee: []
created_date: '2026-12-10T03:29:00Z'
updated_date: '2026-12-10T04:10:00Z'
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
- [ ] #1 Startup recovery settles every running level-3 answer regardless of age; data-model.md is amended
- [ ] #2 A judge store failure is logged without secrets or text
- [ ] #3 A reloaded page polls an answer while any chip shows checking or the turn is streaming, and stops when final
- [ ] #4 Tests cover the young-answer restart and the reload poll
- [ ] #5 Spec phase: User Story 1 - A restart settles every open answer (Priority: P1)
- [ ] #6 Spec phase: User Story 2 - A judge store failure is visible (Priority: P2)
- [ ] #7 Spec phase: User Story 3 - A reloaded page catches up (Priority: P1)
- [ ] #8 Spec phase: Polish & Cross-Cutting Concerns
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Claimed 2026-12-10 by the Q&A debt sweep (docs/design/qa-debt-sweep-2026-12-10-runbook.md), Lane 1. Worktree nested under the session worktree.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch 1 = phases 1-2 (recorded grouping: core-side, small). Commits 428e138, 5a910a1. Sweep has no age gate; one settleChecking helper marks open citations not-verified/interrupted for running and streaming answers. onJudgeError({answerId, code}) is wired to one console.error line in apps/server/src/app.ts. pnpm check green.
<!-- SECTION:NOTES:END -->
