---
id: TASK-180
title: 'Timeline: one row for one plan, its events opening in place'
status: In Progress
assignee: []
created_date: '2026-12-16T05:38:25Z'
updated_date: '2026-12-16T17:38:54Z'
labels:
  - declutter
dependencies:
  - TASK-159
ordinal: 158000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A plan's proposed, approved and applied events show as one Timeline row that says where the plan ended; its events open in place (Q3). Every event is still recorded and still in the audit trail. Filters and every other row stay. Decision: docs/decisions/task-158-declutter-plans-elsewhere.md. Mock-up: docs/design/declutter/phase-2/round-1/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A plan has one Timeline row, with its events one click away
- [ ] #2 The audit trail still holds every event
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 145 (specs/145-timeline-plan-row). Stacked on TASK-159. Dispatch sonnet-implementer.
<!-- SECTION:PLAN:END -->
