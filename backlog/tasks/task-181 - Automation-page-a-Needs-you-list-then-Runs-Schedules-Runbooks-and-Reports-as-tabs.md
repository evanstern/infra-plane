---
id: TASK-181
title: >-
  Automation page: a Needs you list, then Runs, Schedules, Runbooks and Reports
  as tabs
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T05:44:38Z'
updated_date: '2026-12-16T18:38:57Z'
labels:
  - declutter
dependencies:
  - TASK-166
ordinal: 159000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The four stacked sections of the Automation page become tabs and the page opens on Runs (Q2). Above the tabs a short Needs you list names a run that waits and a schedule whose last run failed; a tab shows a count when something in it needs the operator. Rows are one line: a run is state, what was asked, one fact, the agent, when; a runbook says in words whether it can be run from here; a report shows one line of what it found. Deep links #runs, #schedules, #reports and ?new=schedule keep working and select the tab. Decision: docs/decisions/task-158-declutter-automation.md. Mock-up: docs/design/declutter/phase-3/round-1/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The page shows one section at a time, as tabs, and opens on Runs
- [x] #2 A Needs you list names waiting runs and schedules whose last run failed, and is absent when there are none
- [x] #3 The existing deep links select the matching tab
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/151-automation-tabs (spec, plan, tasks). Lane B of the declutter build sweep. Built by sonnet-implementer in .worktrees/task-181, one PR.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(Second dispatch reconciled SectionTabs to lane A's shared API. served= is from each implementer's own report; the subagent transcript is not readable on this host.)
Contract: report list summaries gain headline (nullable string), filled from the report's first fact.
Agent keys: TASK-192 merged first and moved agent keys to Settings > Access, so this card removes the link instead of moving it to the foot (spec 151 item 5 amended).
Local gates after merging main: turbo check 387 of 388 green; store-postgres#test needs Postgres (CI runs it). e2e agents, investigator, reports, schedules, hygiene, drift-checks, image-updates, provisioning passed locally on a dev harness; cert-renewal, expiry, patching, runbooks, command-bar could not run there, left to CI. Screenshots: /mnt/project-files/declutter-build/task-181/.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The Automation page is a Needs you list (waiting runs, schedules whose last run failed; absent when empty) above four tabs, Runs, Schedules, Runbooks and Reports, opening on Runs; tabs with something that needs the operator show a count. Rows are one line; a runbook says in words whether it runs from here; a report shows a one-line headline (new contract field). Deep links #runs, #schedules, #runbooks, #reports, #schedule-<id> and ?new=schedule select the tab. Shared SectionTabs in packages/ui. Spec 151.
<!-- SECTION:FINAL_SUMMARY:END -->
