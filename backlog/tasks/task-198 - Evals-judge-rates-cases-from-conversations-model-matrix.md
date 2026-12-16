---
id: TASK-198
title: 'Evals: judge rates, cases from conversations, model matrix'
status: To Do
assignee: []
created_date: '2026-12-16T23:29:20Z'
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
- [ ] #1 Judge calibration reports TPR and TNR separately
- [ ] #2 An operator can turn a conversation into a draft eval case
- [ ] #3 A run can compare models by role across a set
<!-- AC:END -->
