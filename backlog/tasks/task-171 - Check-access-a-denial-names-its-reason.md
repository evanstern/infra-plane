---
id: TASK-171
title: 'Check access: a denial names its reason'
status: To Do
assignee: []
created_date: '2026-12-16T05:17:00Z'
labels:
  - authz
  - ux
dependencies: []
priority: low
ordinal: 150000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Live test 19 (2026-12-15): Settings > Check access names the binding when it allows, but a denial reads only 'Denied.' The test plan expects the deciding policy to be named.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A denial says which policy decided, or that no binding covers the request
<!-- AC:END -->
