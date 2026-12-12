---
id: TASK-120
title: 'Inbox snooze: a date picker and quick choices for common times'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-12T04:59:00Z'
updated_date: '2026-12-12T20:11:22Z'
labels:
  - web
dependencies: []
priority: low
ordinal: 116000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Operator feedback 2026-12-12, live test 5. Snooze works, and the audit log records the end time and the reason. The form (apps/web/app/components/inbox/disposition-form.tsx) offers one native datetime-local field. The operator asks for a date picker, and for quick choices for common times: 1 hour, 12 hours, 24 hours, next week.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The snooze form offers quick choices that include 1 hour, 12 hours, 24 hours and next week
- [ ] #2 The snooze form offers a date picker with a time for any other end time
- [ ] #3 A quick choice sets the same end time field that the audit log records
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/098-snooze-picker: quick choices (1h, 12h, 24h, next Monday 09:00 local) and a calendar+time popover filling one end-time value; fixed-clock tests; e2e through the audit log.
<!-- SECTION:PLAN:END -->
