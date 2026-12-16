---
id: TASK-178
title: >-
  Inbox: approve a plan in its evidence pane, and an approved plan that has not
  run is an item
status: In Progress
assignee: []
created_date: '2026-12-16T05:38:17Z'
updated_date: '2026-12-16T20:36:47Z'
labels:
  - declutter
dependencies:
  - TASK-177
ordinal: 156000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
In the evidence pane of a plan item the plan block replaces the single Review and approve button; the list, the pane and Ask, Snooze and Dismiss stay. An approved plan that has not run is an item under Cannot wait until it runs, is withdrawn or lapses (Q2). Decision: docs/decisions/task-158-declutter-plans-elsewhere.md. Mock-up: docs/design/declutter/phase-2/round-1/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A plan item's evidence pane shows the plan block with its buttons
- [ ] #2 An approved plan that has not run is listed under Cannot wait, and leaves when it runs, is withdrawn or lapses
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 149 (specs/149-inbox-plan-block). Stacked on TASK-177. Dispatch sonnet-implementer.
<!-- SECTION:PLAN:END -->
