---
id: TASK-169
title: 'VM page: a missing disk reading does not write a refused audit row'
status: To Do
assignee: []
created_date: '2026-12-16T05:17:00Z'
labels:
  - audit
  - bug
dependencies: []
priority: medium
ordinal: 148000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Live test 11 (2026-12-15): each time the page of a VM with no disk reading opens, the audit log gains a refused row, 'no disk reading for vm:<id>/disk' (GateError storage.unknown_share in packages/core/src/app/storage/service.ts). Refused rows are never grouped, so ordinary page views bury real refusals.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Opening the page of a VM with no disk reading writes no refused row
- [ ] #2 A real refusal is still audited
<!-- AC:END -->
