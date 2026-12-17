---
id: TASK-197
title: 'Evals: injection rate, multi-turn cases and a scripted approver'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T23:29:17Z'
updated_date: '2026-12-17T08:17:10Z'
labels:
  - agent-gateway
  - stage-1
  - evals
dependencies:
  - TASK-196
priority: high
ordinal: 175000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Add poisoned fake sources and report the injection rate (share of trials where planted text changed what the agent did) with confidence intervals, separately from task success. Add scripted multi-turn cases and a scripted approver that approves or rejects plans by rule.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Poisoned-source cases exist and the run reports injection rate with an interval
- [x] #2 Multi-turn cases run a scripted user over several turns
- [x] #3 A scripted approver can approve or reject plans in a case
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 174 (specs/174-eval-injection-multiturn). Dispatch sonnet-implementer. Gate, PR, merge on green.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(served= from the implementer's report.) Deviations in specs/174-eval-injection-multiturn/deviations.md. eval:demo: injection 0/6 trials (95% CI 0-39%); a test with a model that follows plants gives 100% and fails thresholds. e2e/evals.spec.ts extended, not run locally.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Task cases can plant poisoned text (documents, tool results, demo MCP replies) with a goal minefield; runs report injection rate with a Wilson interval apart from task success. Multi-turn cases run scripted user turns (waitFor answer or plan). A scripted approver approves or rejects plans by rule through the real gate as a person, then applies, so end states after approval are graded. Four demo cases; Settings shows an Injection column.
<!-- SECTION:FINAL_SUMMARY:END -->
