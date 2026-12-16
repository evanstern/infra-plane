---
id: TASK-189
title: >-
  Stack page: containers open in place, storage, networks and Reconcile in one
  line each
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T06:08:15Z'
updated_date: '2026-12-16T21:58:12Z'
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
- [x] #1 A container is a one-line row that opens to its details and its Restart and Stop buttons
- [x] #2 Volumes and networks, and Reconcile, are each one line that opens
- [x] #3 The node, service and share Overviews are unchanged
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 161 (specs/161-stack-page-one-line); branch cut from task-186-wip (TASK-185 on main). Dispatched to sonnet-implementer.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(served= from the implementer's report; the subagent transcript is not readable on this host.)
Local gate green except store-postgres testcontainers suites (no docker; CI runs them). Reconcile line says what the data says (a deploy plan is proposed when a check finds drift); ReconcileView has no interval. Volume data has no reason field for unknown state, so none is shown. Node, service and share heads/tabs already match from TASK-185/186; their Overviews unchanged.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5 (e2e run: full suite locally, 268 passed; fixed a duplicate image-update line in the stack head's Needs you; help note linked from estate.md)
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The stack Overview lists containers as one-line rows (name, state, health, uptime) that open in place to image, restarts, storage and the Restart and Stop buttons; the Workloads table is gone. Volumes and networks fold into one line; Reconcile is one line that opens to its switch. Image updates not already in a plan show in the head's Needs you. The stack layout feeds tab dots (Health for down or flapping checks, Changes for drift).
<!-- SECTION:FINAL_SUMMARY:END -->
