---
id: TASK-189
title: >-
  Stack page: containers open in place, storage, networks and Reconcile in one
  line each
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-16T06:08:15Z'
updated_date: '2026-12-16T18:39:10Z'
labels:
  - declutter
dependencies:
  - TASK-185
  - TASK-186
ordinal: 167000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The stack Overview lists its containers as one-line rows (name, state, health, uptime) that open in place to the image, restarts, storage and the Restart and Stop buttons, in place of the six-column Workloads table. Volumes and networks fold into one line that opens. Reconcile becomes one line that says whether it is on, with its explanation and switch on click. The head takes the brief of TASK-185 with Deploy as a button and the rest in the Actions menu; the tabs are Overview, Changes, Health, Logs, with Dependencies and Secrets under More (TASK-186). A known update shows in Needs you. The node, service and share pages take the new head and tabs only; their Overviews stay as built. Decision: docs/decisions/task-158-declutter-estate-pages.md. Mock-up: docs/design/declutter/phase-4/round-2/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A container is a one-line row that opens to its details and its Restart and Stop buttons
- [ ] #2 Volumes and networks, and Reconcile, are each one line that opens
- [ ] #3 The node, service and share Overviews are unchanged
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 161 (specs/161-stack-page-one-line); branch cut from task-186-wip (TASK-185 on main). Dispatched to sonnet-implementer.
<!-- SECTION:PLAN:END -->
