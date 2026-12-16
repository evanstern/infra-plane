---
id: TASK-181
title: >-
  Automation page: a Needs you list, then Runs, Schedules, Runbooks and Reports
  as tabs
status: To Do
assignee: []
created_date: '2026-12-16T05:44:38Z'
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
- [ ] #1 The page shows one section at a time, as tabs, and opens on Runs
- [ ] #2 A Needs you list names waiting runs and schedules whose last run failed, and is absent when there are none
- [ ] #3 The existing deep links select the matching tab
<!-- AC:END -->
