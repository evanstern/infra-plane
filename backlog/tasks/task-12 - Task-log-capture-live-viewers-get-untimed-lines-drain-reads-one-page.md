---
id: TASK-12
title: 'Task-log capture: live viewers get untimed lines; drain reads one page'
status: Done
assignee: []
created_date: '2026-12-09T17:05:00Z'
updated_date: '2026-12-09T17:18:00Z'
labels:
  - bug
dependencies: []
ordinal: 11000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found 2026-12-09 at the TASK-11 sweep close (advisor review, confirmed on main at 5039df3). Two defects in packages/core/src/app/gate.ts.

(1) The plan page's SSE stream polls on its own 1 s timer. While a step is still running, gate.taskLog continues live past the stored lines whenever the record is not complete, and it falls back to a live read before the first capture write. The viewer gets those lines with at: null, and its served cursor moves past them. The lines are never re-served with their stored times. This contradicts spec 005 SC-001 and SC-002 and TASK-11 AC 2 for live viewers. Replays after the apply are correct.

(2) makeCapture reads one hypervisor page per call. Proxmox pages hold at most 500 lines (LOG_LIMIT). A step that ends with more than one page unread is marked complete, and a complete record never asks the hypervisor again, so the remaining lines are hidden.

Fix direction (for the spec, not decided here): while the step is running, serve only stored lines and never continue live; the drain loops until the hypervisor returns no new lines before it sets complete.

Spec: specs/006-task-log-live-times
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A live viewer receives every line with its stored time while the step runs
- [x] #2 The drain reads every remaining page before it marks the stored log complete
- [x] #3 Tests cover a running step read mid-capture and a final log longer than one page
- [x] #4 Spec phase: User Story 1 - A live viewer sees every line with its time (Priority: P1)
- [x] #5 Spec phase: User Story 2 - A long log is captured to its end (Priority: P1)
- [x] #6 Spec phase: Polish & Cross-Cutting Concerns
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Worktree deviation (2026-12-09): the harness refuses writes under the root's .worktrees/, so the task worktree lives at .claude/worktrees/gracious-wright-4f9e90/.worktrees/task-12, cut from origin/main. Operator asked to run TASK-12 on 2026-12-09, after the sweep closed.

Dispatch grouping (2026-12-09): phases 1 and 2 run as one sonnet-implementer dispatch; both edit gate.ts and the same test file. Phase 3 belongs to the orchestrator.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Phases 1-2 done (9f01776, 153f608): running steps serve stored lines only; capture reads pages until no new line, cap, a non-advancing page, or 100 pages. pnpm check green (469 passed). One spec 005 test stub adjusted for the extra empty-page read; assertions unchanged.

spec-bridge sync: User Story 1 - A live viewer sees every line with its time (Priority: P1): 3/3 · User Story 2 - A long log is captured to its end (Priority: P1): 3/3 · Polish & Cross-Cutting Concerns: 2/2 — status In Progress → Done

AC 1-3 ticked by the orchestrator: running-step read tests (9f01776) and multi-page capture tests (153f608); e2e green in light and dark.

Merged 2026-12-09 as PR #11 (merge commit 931c864) after CI passed: check, e2e, gitleaks, deny-list. Authority: the operator's 'run TASK-12 now' (2026-12-09), read as covering merge on green; the orchestrator stated this reading in session before merging, and the operator did not object. Run after the sweep runbook closed, so it is logged here, not in the runbook. Worktree and branch removed.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
All spec tasks complete (User Story 1 - A live viewer sees every line with its time (Priority: P1): 3/3 · User Story 2 - A long log is captured to its end (Priority: P1): 3/3 · Polish & Cross-Cutting Concerns: 2/2). Derived Done by spec-bridge sync.
<!-- SECTION:FINAL_SUMMARY:END -->
