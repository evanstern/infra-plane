---
id: TASK-151
title: >-
  Host housekeeping: the guide names the wrong right for the pending updates
  list
status: Done
assignee:
  - '@claude'
created_date: '2026-12-13T03:55:00Z'
updated_date: '2026-12-13T06:01:13Z'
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
- [x] #1 docs/host-housekeeping.md names Sys.Modify for the pending updates list and says what else that right allows
- [x] #2 Without that right the panel shows updates as unknown and names the missing right
- [x] #3 Disks and firewall still show when the updates read is refused
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Lane C wave 5. Spec 128 (specs/128-housekeeping-updates-right). Branch claude/project-thread-ke5s57.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The Proxmox adapter names Sys.Modify on /nodes/<node> when the pending-updates read is refused; the core shows that reason on the updates check and the node panel shows updates as unknown with it, beside disks and firewall. docs/host-housekeeping.md corrected. Spec 128.
<!-- SECTION:FINAL_SUMMARY:END -->
