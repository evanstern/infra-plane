---
id: TASK-182
title: 'Schedules: one button on a row, the rest in a menu, the row opens to its runs'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T05:44:41Z'
updated_date: '2026-12-16T18:18:09Z'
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
- [x] #1 A schedule row shows one button and a menu with the other actions
- [x] #2 The row opens in place to its last runs
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/150-schedule-row-menu (spec, plan, tasks). Lane B of the declutter build sweep. Built by sonnet-implementer in .worktrees/task-182, one PR.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(served= is from the implementer's own report; the subagent transcript is not readable on this host.)
Local gates after merging main: turbo check 387 of 388 tasks green; store-postgres#test needs a Postgres the container lacks (CI runs it). e2e schedules.spec passes locally; hygiene, drift-checks and patching e2e could not run in the container's stripped stack, left to CI. Screenshots: /mnt/project-files/declutter-build/task-182/.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
A schedule row is one line that opens in place to its last runs (the whole line is the toggle). It shows one button, Run now or Resume when paused; Edit, Pause and Delete are in a More actions menu, and Delete keeps its confirmation. Tests, e2e walks and help notes updated. Spec 150.
<!-- SECTION:FINAL_SUMMARY:END -->
