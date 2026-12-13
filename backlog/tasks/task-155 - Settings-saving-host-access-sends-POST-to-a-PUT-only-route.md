---
id: TASK-155
title: 'Settings: saving host access sends POST to a PUT-only route'
status: To Do
assignee: []
created_date: '2026-12-13T07:06:31Z'
labels:
  - settings
  - bug
dependencies: []
priority: medium
ordinal: 143000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found while building TASK-152 (2026-12-13): putHostAccess in apps/web/app/lib/api.ts sends POST to /api/host-access/:entity, which only accepts PUT. The demo is read-only, so e2e never saves host access; a real deployment's Save on the host access form likely fails.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Saving host access in Settings succeeds against the real API
- [ ] #2 A test exercises the client method against the route's verb
<!-- AC:END -->
