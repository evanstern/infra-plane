---
id: TASK-168
title: 'Task log: reconnect after a dropped stream, and show a drill''s restore output'
status: To Do
assignee: []
created_date: '2026-12-16T05:17:00Z'
labels:
  - plans
  - bug
dependencies: []
priority: medium
ordinal: 147000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Live tests 15 and 16 (2026-12-15): a drill plan's task log stays at 0 lines and shows both 'Waiting for output...' and 'end of log' after the drill ended, though the hypervisor's restore task has output. Also, the plan page closes its EventSource on any error and never reconnects (apps/web/app/routes/plans.$id.tsx), so one dropped connection stops the log until a reload. The progress bar and per-step output are TASK-161 on the design branch; settle the overlap when either starts.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A drill plan shows its restore task's log while it runs and afterwards
- [ ] #2 A dropped log stream reconnects without repeating or losing lines
- [ ] #3 An ended log with no lines says there was no output, not that it is waiting
<!-- AC:END -->
