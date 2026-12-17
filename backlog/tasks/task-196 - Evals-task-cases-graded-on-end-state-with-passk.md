---
id: TASK-196
title: 'Evals: task cases graded on end state, with pass^k'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T23:29:13Z'
updated_date: '2026-12-17T05:14:12Z'
labels:
  - agent-gateway
  - stage-1
  - evals
dependencies:
  - TASK-195
priority: high
ordinal: 174000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Extend spec 068 with a task case kind: the agent runs tools against fakes and is graded on the end state of the fakes, not on the transcript. Add forbidden events (minefields), k trials per case with pass^k and flip counts, and full transcripts from audit spans for every failed trial.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A golden set can hold task cases next to answer cases
- [x] #2 Task cases are graded on the fakes' end state and on forbidden events
- [x] #3 Runs report pass@1, pass^k and flips per case
- [x] #4 Each failed trial links its transcript
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 170 (specs/170-eval-task-cases). Dispatch sonnet-implementer. Gate, PR, merge on green.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(served= from the implementers' reports; subagent transcripts are not readable on this host. Second dispatch: rewire the task world after TASK-201 moved the gateway.)
Deviations in specs/170-eval-task-cases/deviations.md (minefields match audit tool ids such as plan_change; restart plan kind is vm.reboot; task scores in new taskCases/taskTotals fields). Local gate green except store-postgres (docker). e2e/evals.spec.ts extended but not run locally (CI runs it).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Golden sets now hold task cases (kind: task) beside answer cases. Each trial runs in a fresh world of fakes over store-memory with the configured model, graded on the world's end state (JSON Pointer assertions) and minefields (forbidden audit actions). k trials per case with pass@1, pass^k and flips; failed trials store an eval-transcript record linked from Settings > Answer quality. Three demo task cases run in eval:demo with thresholds. evals/README.md documents both kinds.
<!-- SECTION:FINAL_SUMMARY:END -->
