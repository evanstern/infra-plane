---
id: TASK-182
title: 'Schedules: one button on a row, the rest in a menu, the row opens to its runs'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-16T05:44:41Z'
updated_date: '2026-12-16T16:55:23Z'
labels:
  - declutter
dependencies: []
ordinal: 160000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A schedule row is one line (title, cadence, next run, last result) that opens in place to its last runs. It shows one button, Run now, or Resume when paused; Edit, Pause and Delete are in a menu (Q3). Delete keeps its confirmation. Decision: docs/decisions/task-158-declutter-automation.md. Mock-up: docs/design/declutter/phase-3/round-1/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A schedule row shows one button and a menu with the other actions
- [ ] #2 The row opens in place to its last runs
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/150-schedule-row-menu (spec, plan, tasks). Lane B of the declutter build sweep. Built by sonnet-implementer in .worktrees/task-182, one PR.
<!-- SECTION:PLAN:END -->
