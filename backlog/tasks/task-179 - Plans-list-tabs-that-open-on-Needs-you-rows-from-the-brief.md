---
id: TASK-179
title: 'Plans list: tabs that open on Needs you, rows from the brief'
status: In Progress
assignee: []
created_date: '2026-12-16T05:38:21Z'
updated_date: '2026-12-16T17:38:53Z'
labels:
  - declutter
dependencies:
  - TASK-159
ordinal: 157000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The status filter of the plans list becomes tabs and the list opens on Needs you (Q4). The filter by VM stays. A row is the state, the brief's title and its first fact, who and when, in place of the action id and the VM number. Decision: docs/decisions/task-158-declutter-plans-elsewhere.md. Mock-up: docs/design/declutter/phase-2/round-1/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The list opens on Needs you, with the other states as tabs
- [ ] #2 A row shows the brief's title and first fact, not the action id
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 144 (specs/144-plans-list-tabs). Stacked on TASK-159. Dispatch sonnet-implementer.
<!-- SECTION:PLAN:END -->
