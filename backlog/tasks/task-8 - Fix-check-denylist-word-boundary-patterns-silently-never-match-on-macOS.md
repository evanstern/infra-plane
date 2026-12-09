---
id: TASK-8
title: 'Fix check-denylist: word-boundary patterns silently never match on macOS'
status: Done
assignee: []
created_date: '2026-12-09T05:50:00Z'
updated_date: '2026-12-09T17:39:00Z'
labels:
  - ci
  - bug
dependencies: []
ordinal: 8000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found 2026-12-09 while planning TASK-7. scripts/check-denylist.sh runs git grep -E. On macOS, git grep's ERE does not honour \b, so patterns such as \bjace\b match nothing. The script also discards git grep's stderr and treats every non-zero exit as no match, so a pattern that cannot be evaluated passes silently. The Linux CI runner honours \b, so local and CI results differ: a branch can scan clean locally and fail in CI. Fix: use one regex dialect on every platform (git grep -P, PCRE), fail on a grep error (exit status above 1), and add self-test cases for \b and for an invalid pattern.

Spec: specs/003-denylist-pcre
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 check-denylist.sh gives the same result on macOS and Linux for word-boundary patterns
- [x] #2 An invalid pattern fails the scan instead of passing
- [x] #3 The self-test covers both cases
- [x] #4 Spec phase: Self-test first (User Story 3, Priority: P2)
- [x] #5 Spec phase: One dialect, fail closed (User Stories 1 and 2, Priority: P1)
- [x] #6 Spec phase: Polish
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Worktree deviation (2026-12-09): the harness refused writes under the root's .worktrees/, so the task worktree lives in the orchestrator session's isolation root at .claude/worktrees/gracious-wright-4f9e90/.worktrees/task-8 (moved with git worktree move). Branch and base are unchanged.
Dispatch grouping (2026-12-09): tasks.md phases 1 and 2 run as one sonnet-implementer dispatch; both touch the same two small scripts. Phase 3 is orchestrator verification.
Advisor: phase=unscheduled-spec-review served=claude-fable-5-2 outcome=adopted

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phases 1-2 (T001-T012) landed in 4327569 and 20ce2b6; self-test 12/12 ok on macOS. T013: fixed scan clean against the operator's local deny-list (11 patterns, no new hits) on 2026-12-09.

Card ACs 1-3 verified 2026-12-09: self-test 12/12 on macOS and green in CI's Ubuntu denylist job on PR #8 (word-boundary and invalid-pattern cases included).

spec-bridge sync: Self-test first (User Story 3, Priority: P2): 5/5 · One dialect, fail closed (User Stories 1 and 2, Priority: P1): 7/7 · Polish: 2/2 — status In Progress → Done

Private deny-list review under PCRE (spec 003 Assumptions), 2026-12-09, operator with orchestrator; no pattern text recorded. All 11 patterns compile. Patterns #8 and #9 use \b/\d classes, the only ones whose behaviour changed; both verified against matches and near-misses. Finding: #9 missed a separator-less spelling of the values it covers; operator widened it. Local list re-scanned clean on main; DATA_SCAN_DENYLIST secret updated from the edited file (2026-12-09T17:39:36Z). Review complete.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
All spec tasks complete (Self-test first (User Story 3, Priority: P2): 5/5 · One dialect, fail closed (User Stories 1 and 2, Priority: P1): 7/7 · Polish: 2/2). Derived Done by spec-bridge sync.
<!-- SECTION:FINAL_SUMMARY:END -->
