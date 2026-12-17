---
id: TASK-198
title: 'Evals: judge rates, cases from conversations, model matrix'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T23:29:20Z'
updated_date: '2026-12-17T11:34:20Z'
labels:
  - agent-gateway
  - stage-1
  - evals
dependencies:
  - TASK-196
priority: medium
ordinal: 176000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Split the judge calibration (spec 122) into true-positive and true-negative rates, with 30 to 50 labelled cases per label. Add 'Make eval case' from a conversation or a rejected tool turn. Run golden sets against the models configured for each role and show a matrix.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Judge calibration reports TPR and TNR separately
- [x] #2 An operator can turn a conversation into a draft eval case
- [x] #3 A run can compare models by role across a set
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 176 (specs/176-judge-rates-cases-matrix), cut from TASK-197's branch (evals overlap). Dispatch sonnet-implementer. PR after 197 merges.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Second dispatch merged main after 197 (squash), 214 and 202: kept eval-case-draft, eval-matrix and guard-eval record types and both Settings rows (Compare models, Guard).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Judge rates, conversation-to-case and model matrix (spec 176): judge calibration reports TPR and TNR separately with intervals; 'Make eval case' turns a conversation into an eval-case-draft record for review; an eval run can compare models by role across a case set (matrixId, role override, cancel) with a side-by-side view under Settings > Answer quality > Compare models. Help notes and evals README drafts section; deviations in specs/176-judge-rates-cases-matrix.
<!-- SECTION:FINAL_SUMMARY:END -->
