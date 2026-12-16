---
id: TASK-173
title: 'Agent runtimes: replace a missed key, and recover when Copy fails'
status: To Do
assignee: []
created_date: '2026-12-16T05:17:00Z'
labels:
  - settings
  - agents
  - ux
dependencies: []
priority: medium
ordinal: 152000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Live test 4 (2026-12-15): the operator missed a runtime's key, which is shown once, and found no way to get a new one. Revoking the runtime frees its name, but the page does not say so. Copy failed where the browser denies clipboard writes, with only an error. A second Add replaces the first key on screen. The Role field keeps its default unnoticed: an investigator was saved as General.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A runtime's key can be replaced in place, or the page says that Revoke frees the name
- [ ] #2 When Copy fails, the key is selected and the page says to copy it by keyboard
- [ ] #3 Adding another runtime does not hide a key that was not dismissed
- [ ] #4 The role is chosen explicitly
<!-- AC:END -->
