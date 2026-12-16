---
id: TASK-164
title: 'Runbook: a command''s plan is shown in its step'
status: To Do
assignee: []
created_date: '2026-12-16T05:06:44Z'
labels:
  - declutter
dependencies:
  - TASK-159
  - TASK-162
  - TASK-163
ordinal: 152000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A command step shows its plan in place: exact command, host, account, what it changes, Approve and run, then its output in the step. The plan page stays reachable from the step's fine print. No second page is needed to finish a run (P8). Decision: docs/decisions/task-158-declutter-plan-runbook.md. Mock-up: docs/design/declutter/round-2/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A two-command runbook can be run start to finish without leaving its page
- [ ] #2 Each command still creates its own plan and audit entries
<!-- AC:END -->
