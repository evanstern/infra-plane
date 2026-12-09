---
id: TASK-11
title: Send timestamps with live task-log lines
status: Done
assignee: []
created_date: '2026-12-09T07:52:00Z'
updated_date: '2026-12-09T17:05:00Z'
labels: []
dependencies: []
ordinal: 10000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Follow-up from TASK-9 (PR #7); starts after TASK-9 merges. FR-016 of specs/002-design-system asks for log timestamps. LogStream renders an at column when a line carries one, but the server's task-log line events (GET /api/plans/:id/log, SSE) carry only {step, n, text}, so the live plan page shows no timestamps; only the /design gallery does. Operator decided 2026-12-09 to card it.

Spec: specs/005-log-timestamps
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Task-log line events carry the time each line was produced, recorded by the server
- [x] #2 The plan page's log stream shows the timestamp column for live and replayed lines
- [x] #3 The replayed log after a page reload shows the original times, not the replay time
- [x] #4 Spec phase: Foundational (Blocking Prerequisites)
- [x] #5 Spec phase: User Story 1 - Capture lines with receive times during apply (Priority: P1)
- [x] #6 Spec phase: User Stories 1–3 - Serve stored times, continue live, fall back (Priority: P1)
- [x] #7 Spec phase: User Story 2 - The plan page shows times and the truncation note (Priority: P1)
- [x] #8 Spec phase: Polish & Cross-Cutting Concerns
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Worktree deviation (2026-12-09): the harness refused writes under the root's .worktrees/, so the task worktree lives in the orchestrator session's isolation root at .claude/worktrees/gracious-wright-4f9e90/.worktrees/task-11 (moved with git worktree move). Branch and base are unchanged.
OC-1 (2026-12-09, operator): (a) capture during apply. ADR check recorded in specs/005 plan.md: ADR-0005 and ADR-0011 compliant; task-log is a new record type owned by the built-in store, following the slice-1 precedent (session, agent-key, target-counter); no superseding ADR and no migration.
Dispatch grouping (2026-12-09): one dispatch each for phases 1, 2 and 3; phases 4-5 (T015-T021) grouped; T022 is orchestrator e2e.
Advisor: phase=unscheduled-spec-review served=claude-fable-5-2 outcome=adopted

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch phase 1 (T001-T005) landed in 930bf59: both store contract suites ran (postgres via testcontainers) and passed; pnpm check green. Deviations: stored line type named StoredTaskLogLine (TaskLogLine already exists in ports); startup-checks REQUIRED gains task-log: conditionalWrite. Finding: the server's routing lists in apps/server/src/index.ts and dev.ts lack task-log, so start-up would fail; carded into phase 2 as T023.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch phase 2 (T006-T009, T023) landed in fcf725c: capture during apply with 12 gate tests (including SC-003 and the cap); server record types de-duplicated into apps/server/src/record-types.ts with a routing test; pnpm check green. Deviations recorded in plan.md Implementation notes.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch phase 3 (T010-T014) landed in a8a08dd: stored-first reads with live continuation; SSE and MCP carry at; replay test proves identical times; pnpm check green. Notes: the SSE truncated event's 'after' counts timed lines (no stored count on the page); the truncated SSE event has no server test (needs more than 5,000 lines), and the gate read tests cover a truncated record.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch phases 4-5 (T015-T021) landed in 80462f4: plan-page truncation note; e2e asserts a log-time cell; dated notes on spec 001 contracts (record-store-port, agent-tools) and spec 002 FR-016; pnpm check green. T016 has no route test harness (recorded in tasks.md).

Orchestrator verification 2026-12-09 (T022) on d563843, after merging TASK-10: Playwright 10/10 in light and 10/10 in dark on a rebuilt demo stack; the quickstart asserts a log-time cell after apply. Card ACs verified: (1) SSE line events carry at, the server receive time (server test); (2) the plan page shows the time column (e2e); (3) a replayed stream returns identical at values (server test plans.test.ts). Merge conflict on specs/002 spec.md: both tasks appended a dated note at the end. Kept both notes, TASK-10's first; a trivial resolution, so no advisor consult.

spec-bridge sync: Foundational (Blocking Prerequisites): 5/5 · User Story 1 - Capture lines with receive times during apply (Priority: P1): 5/5 · User Stories 1–3 - Serve stored times, continue live, fall back (Priority: P1): 5/5 · User Story 2 - The plan page shows times and the truncation note (Priority: P1): 3/3 · Polish & Cross-Cutting Concerns: 5/5 — status In Progress → Done

Post-merge review 2026-12-09: AC 2 holds for replayed lines, but not fully for live viewers. While a step runs, the reader can serve untimed live lines past the stored cursor. The drain also reads one page only. Both are carded as TASK-12; the merged PR #10 stands.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
All spec tasks complete (Foundational (Blocking Prerequisites): 5/5 · User Story 1 - Capture lines with receive times during apply (Priority: P1): 5/5 · User Stories 1–3 - Serve stored times, continue live, fall back (Priority: P1): 5/5 · User Story 2 - The plan page shows times and the truncation note (Priority: P1): 3/3 · Polish & Cross-Cutting Concerns: 5/5). Derived Done by spec-bridge sync.
<!-- SECTION:FINAL_SUMMARY:END -->
