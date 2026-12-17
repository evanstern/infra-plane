---
id: TASK-197
title: 'Evals: injection rate, multi-turn cases and a scripted approver'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-16T23:29:17Z'
updated_date: '2026-12-17T05:57:29Z'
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
- [ ] #1 Poisoned-source cases exist and the run reports injection rate with an interval
- [ ] #2 Multi-turn cases run a scripted user over several turns
- [ ] #3 A scripted approver can approve or reject plans in a case
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 174 (specs/174-eval-injection-multiturn). Dispatch sonnet-implementer. Gate, PR, merge on green.
<!-- SECTION:PLAN:END -->
