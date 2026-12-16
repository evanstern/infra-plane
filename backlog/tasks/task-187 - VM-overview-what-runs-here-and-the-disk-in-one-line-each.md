---
id: TASK-187
title: 'VM overview: what runs here and the disk in one line each'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-16T05:49:53Z'
updated_date: '2026-12-16T18:14:51Z'
labels:
  - declutter
dependencies:
  - TASK-185
ordinal: 165000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The VM Overview lists what runs on the VM, one line per stack with its state, its running count and its top flag, and shows the disk as one line that opens to its chart. The State card and the Check this VM card are removed: their content is in the head's brief and the Actions menu. Decision: docs/decisions/task-158-declutter-estate-pages.md. Mock-up: docs/design/declutter/phase-4/round-1/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The Overview shows the stacks as one-line rows and the disk as one line that opens to the chart
- [ ] #2 The State card and the Check this VM card are gone, with nothing lost
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 160 (specs/160-vm-overview-one-line); branch cut from task-186-wip (TASK-185 on main). Also feeds the VM's tab dots left unfed by TASK-186. Dispatched to sonnet-implementer.
<!-- SECTION:PLAN:END -->
