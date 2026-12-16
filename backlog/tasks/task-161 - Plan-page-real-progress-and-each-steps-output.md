---
id: TASK-161
title: 'Plan page: real progress and each step''s output'
status: In Progress
assignee: []
created_date: '2026-12-16T05:06:34Z'
updated_date: '2026-12-16T19:23:43Z'
labels:
  - declutter
dependencies:
  - TASK-160
ordinal: 149000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Replace the bar fixed at 30% with real progress: step n of m, the step's own figure when its source reports one, elapsed time otherwise. Show each step's output with the step, including a host command's standard output and error, last lines first and the rest on click (P4, P5). Decision: docs/decisions/task-158-declutter-plan-runbook.md. Mock-up: docs/design/declutter/round-2/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 No progress bar is drawn without a number behind it
- [ ] #2 A host.command plan shows its output on the plan page
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 148 (specs/148-plan-progress-output). Stacked on TASK-162. Dispatch sonnet-implementer.
<!-- SECTION:PLAN:END -->
