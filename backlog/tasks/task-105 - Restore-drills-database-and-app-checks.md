---
id: TASK-105
title: 'Restore drills: database and app checks'
status: To Do
assignee: []
created_date: '2026-12-12T01:31:16Z'
labels:
  - roadmap
  - slice
dependencies:
  - TASK-40
ordinal: 103000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** A drill can also run per-subject database queries and app health checks against the restored, isolated target, as declared checks in IP_DRILLS_FILE.

**Builds on:** TASK-40 (spec 049). Operator answer 2026-12-12: the first version passes on boot, the guest agent and declared file checks; database and app checks come later.

**Open questions for the spec:** how checks reach an isolated VM (guest agent exec only); the check definition format; secrets for database checks (Vaultwarden via deployment config).
<!-- SECTION:DESCRIPTION:END -->
