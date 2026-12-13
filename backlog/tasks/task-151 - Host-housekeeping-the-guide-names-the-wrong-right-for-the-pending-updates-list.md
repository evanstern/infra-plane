---
id: TASK-151
title: >-
  Host housekeeping: the guide names the wrong right for the pending updates
  list
status: To Do
assignee: []
created_date: '2026-12-13T03:55:00Z'
labels:
  - docs
dependencies: []
priority: medium
ordinal: 141000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
docs/host-housekeeping.md says Sys.Audit on /nodes lists pending updates. A real Proxmox 8.4 host refuses GET /nodes/{node}/apt/update with 403 'Permission check failed (/nodes/{node}, Sys.Modify)' when the token holds only Sys.Audit (measured 2026-12-12). Disks and firewall reads work with Sys.Audit. Found while preparing live test 18. First carded as TASK-150, which another card also took.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 docs/host-housekeeping.md names Sys.Modify for the pending updates list and says what else that right allows
- [ ] #2 Without that right the panel shows updates as unknown and names the missing right
- [ ] #3 Disks and firewall still show when the updates read is refused
<!-- AC:END -->
