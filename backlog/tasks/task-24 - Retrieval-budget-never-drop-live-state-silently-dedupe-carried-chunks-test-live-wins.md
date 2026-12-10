---
id: TASK-24
title: >-
  Retrieval budget: never drop live state silently, dedupe carried chunks, test
  live-wins
status: Done
assignee: []
created_date: '2026-12-10T03:29:00Z'
updated_date: '2026-12-10T05:36:00Z'
labels:
  - debt
  - cited-qa
dependencies:
  - TASK-23
priority: medium
ordinal: 23000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Findings F14 and F26c (FR-013 drift). alloc.skipped is discarded (packages/core/src/app/qa.ts:431), so a low-ranked live chunk can be dropped without trace. Live-state-wins exists only in the prompt (packages/core/src/app/qa-prompts.ts:13) and is untested. Carried chunks can be re-added under new handles (packages/core/src/app/qa.ts:431).

Source: refactor triage of TASK-13 (range 84af032..b26bd55). Report: docs/reviews/team-review-gifted-chatelet-d35479-2026-12-10-03-06-34.md. Triage record: docs/reviews/refactor-triage-gifted-chatelet-d35479-2026-12-10-03-06-34.md.

Spec: specs/021-retrieval-budget
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Live-state chunks are never dropped by the chunk budget, or a drop is recorded
- [x] #2 A chunk already carried keeps its handle and is not re-added
- [x] #3 A test covers a document disagreeing with live state
- [x] #4 Spec phase: Live reservation and the skipped record (US1, US2)
- [x] #5 Spec phase: Carried dedupe, live-wins test, notes (US3, US4)
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Claimed 2026-12-10 by the Q&A debt sweep (docs/design/qa-debt-sweep-2026-12-10-runbook.md), Lane 4. Worktree nested under the session worktree.

OC-3 decided 2026-12-10 by the operator (asked in the sweep session): reserve up to 4 of the 16 chunk slots for live-state chunks, and record any item the budget still skips on the answer record. Spec number 021: the runbook planned 020, which TASK-28 took.

Advisor: phase=unscheduled-spec-021-022-review served=claude-fable-5-2 outcome=adopted
Spec 021 amended before dispatch: dedupe runs against the kept carried chunks only (a cap-dropped chunk is reallocated, never lost); identity adds ref.version; live chunks are never deduplicated; budgetSkipped lists partly skipped items too; the live-wins test runs under budget pressure so it fails without the reservation. Lane 4 merge order recorded: TASK-24 first (smaller), then TASK-26; both touch packages/core/src/app/qa.ts. answer.ts is a footprint addition.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch 1 = phase 1, T001-T004. Commits 4cf802b, 7577ebd. Red runs: handles.test.ts 4 failed (scenario 3 passes unchanged by design); qa-budget.test.ts 3 failed. Deviations: an isLive callback instead of a kind constraint (existing tests use kind-less chunks); isLive wired into qa.ts in the first commit so the reservation is live in the real path (the implementer amended its own unpushed commit); budgetSkipped rides in sourcesPatch() so every finalize path stores it; the pressure test ranks the live item last via search rank 20. budgetSkipped: [] added to three test literals.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch 2 = phase 2, T005-T009. Commits a662737, efdb01a. Shape: an optional sameAs predicate in allocateHandles, filtering after the carry cap, so only kept carried chunks suppress a new one; removed duplicates are not counted as skipped. Red runs: qa-dedupe 2 of 3 failed (the live guard passed by design). Live-wins test fails with the reservation reverted (checked, restored). Consequential test changes, both from FR-004: qa-answer's 'at least 4 new' assertion removed (0 new is now correct); qa-demo's follow-up test now asserts one carried runbook handle with no re-add, not a higher new handle.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch 3 = e2e step 5 fix (orchestrator found it: e2e light and dark failed 2/12 at qa.spec.ts:91, toBeGreaterThan(2) received 1). Cause: the follow-up no longer re-adds the runbook chunk under a new number (FR-004), which the old assertion required. Spec 007 quickstart step 5 says new handles continue the numbering; it does not require one. Commits ddb3566, 43b0b3a (the orchestrator caught a distinct-handles assertion that would fail, since the demo cites the carried handle twice, and returned it to the implementer): step 5 now asserts the follow-up cites only the carried runbook handle, and any new handle is numbered above the earlier ones. demo.ts comment only.

Orchestrator gates: pnpm check exit 0, deny-list clean, e2e light 12/12 and dark 12/12 on a fresh demo stack after the step 5 fix (the first run failed 2/12 each, recorded above). T010 ticked.

spec-bridge sync: Live reservation and the skipped record (US1, US2): 4/4 · Carried dedupe, live-wins test, notes (US3, US4): 6/6 — status In Progress → Done
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
All spec tasks complete (Live reservation and the skipped record (US1, US2): 4/4 · Carried dedupe, live-wins test, notes (US3, US4): 6/6). Derived Done by spec-bridge sync.
<!-- SECTION:FINAL_SUMMARY:END -->
