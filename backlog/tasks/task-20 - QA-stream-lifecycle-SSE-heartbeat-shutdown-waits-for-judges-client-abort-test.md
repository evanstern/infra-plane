---
id: TASK-20
title: >-
  Q&A stream lifecycle: SSE heartbeat, shutdown waits for judges, client-abort
  test
status: Done
assignee: []
created_date: '2026-12-10T03:29:00Z'
updated_date: '2026-12-10T04:27:00Z'
labels:
  - debt
  - cited-qa
dependencies: []
priority: medium
ordinal: 19000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Findings F6, F7 and F29. POST /api/qa/turns sends no heartbeat (apps/server/src/api/qa.ts:66) while inventory does every 15 s (apps/server/src/api/inventory.ts:102). Shutdown waits on gate.idle() only (apps/server/src/index.ts:123); qa.idle() (packages/core/src/app/qa.ts:622) is never called. A mid-stream client abort is untested (apps/server/src/api/qa.ts:82).

Source: refactor triage of TASK-13 (range 84af032..b26bd55). Report: docs/reviews/team-review-gifted-chatelet-d35479-2026-12-10-03-06-34.md. Triage record: docs/reviews/refactor-triage-gifted-chatelet-d35479-2026-12-10-03-06-34.md.

Spec: specs/014-qa-stream-lifecycle
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The Q&A SSE stream sends a comment heartbeat every 15 s, as inventory does
- [x] #2 Shutdown races qa idle with the grace period before closing the store
- [x] #3 A test aborts a Q&A stream mid-answer and proves the turn completes and is recorded
- [x] #4 Spec phase: User Story 1 - A quiet stream stays open (Priority: P1)
- [x] #5 Spec phase: User Story 2 - Shutdown lets judges finish (Priority: P1)
- [x] #6 Spec phase: User Story 3 - A client that leaves does not lose the turn (Priority: P1)
- [x] #7 Spec phase: Polish & Cross-Cutting Concerns
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Claimed 2026-12-10 by the Q&A debt sweep (docs/design/qa-debt-sweep-2026-12-10-runbook.md), Lane 2. Worktree nested under the session worktree.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch 1 = phases 1-3 T001-T006 (recorded grouping). Commits 8085787, 0866af5, ca648c6, cf7446e. Shared HEARTBEAT_MS in apps/server/src/api/sse.ts; the Q&A stream writes a heartbeat comment and clears it in a finally. buildQaService builds the single service; index.ts passes it to createApp and shutdown runs drain([gate.idle(), qaService.idle()], grace). drain uses allSettled. Red runs: heartbeat and drain tests failed first. The client-abort test passed on its first run, so the route was already correct and is now proven.

Orchestrator gates: pnpm check exit 0; deny-list clean; e2e on a fresh demo stack, light 12 passed and dark 12 passed.

spec-bridge sync: User Story 1 - A quiet stream stays open (Priority: P1): 2/2 · User Story 2 - Shutdown lets judges finish (Priority: P1): 2/2 · User Story 3 - A client that leaves does not lose the turn (Priority: P1): 2/2 · Polish & Cross-Cutting Concerns: 1/1 — status In Progress → Done
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
All spec tasks complete (User Story 1 - A quiet stream stays open (Priority: P1): 2/2 · User Story 2 - Shutdown lets judges finish (Priority: P1): 2/2 · User Story 3 - A client that leaves does not lose the turn (Priority: P1): 2/2 · Polish & Cross-Cutting Concerns: 1/1). Derived Done by spec-bridge sync.
<!-- SECTION:FINAL_SUMMARY:END -->
