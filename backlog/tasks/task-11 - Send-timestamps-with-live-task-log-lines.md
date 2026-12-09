---
id: TASK-11
title: Send timestamps with live task-log lines
status: In Progress
assignee: []
created_date: '2026-12-09T07:52:00Z'
updated_date: '2026-12-09T16:13:00Z'
labels: []
dependencies: []
ordinal: 10000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Follow-up from TASK-9 (PR #7); starts after TASK-9 merges. FR-016 of specs/002-design-system asks for log timestamps. LogStream renders an at column when a line carries one, but the server's task-log line events (GET /api/plans/:id/log, SSE) carry only {step, n, text}, so the live plan page shows no timestamps; only the /design gallery does. Operator decided 2026-12-09 to card it.

Spec: specs/005-log-timestamps
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Task-log line events carry the time each line was produced, recorded by the server
- [ ] #2 The plan page's log stream shows the timestamp column for live and replayed lines
- [ ] #3 The replayed log after a page reload shows the original times, not the replay time
<!-- AC:END -->
