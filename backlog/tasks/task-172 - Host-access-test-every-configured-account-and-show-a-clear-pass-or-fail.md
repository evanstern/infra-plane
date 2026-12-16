---
id: TASK-172
title: 'Host access: test every configured account and show a clear pass or fail'
status: To Do
assignee: []
created_date: '2026-12-16T05:17:00Z'
updated_date: '2026-12-16T19:20:01Z'
labels:
  - settings
  - ux
dependencies: []
priority: medium
ordinal: 151000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Live test 17 (2026-12-15): Test connection adds one line of text, 'ok' with a time, which is easy to miss. The host's login record showed a login by the hygiene account only, so a pass does not prove that the runbook account works.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The row shows a pass or fail mark for each configured account
- [ ] #2 A failing runbook, patch or drill account fails the test and is named
- [ ] #3 The result is announced to a screen reader and does not depend on color alone
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-16 (lane D): TASK-193 (PR 159) added Test all and a pass/fail sentence per host, but it calls the same per-host test as before (one result per host, no contract change). It does NOT test each of the four accounts. This card stays open for that part; when the test result gains per-account results, the Settings host row (spec 164 D2) names the failing account.
<!-- SECTION:NOTES:END -->
