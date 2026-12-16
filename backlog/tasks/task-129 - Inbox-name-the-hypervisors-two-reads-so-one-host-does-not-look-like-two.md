---
id: TASK-129
title: 'Inbox: name the hypervisor''s two reads so one host does not look like two'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T06:01:00Z'
updated_date: '2026-12-16T05:18:00Z'
labels: []
dependencies: []
priority: medium
ordinal: 122000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found 2026-12-12 in production. The Inbox quiet panel lists two sources, both named hypervisor, for one Proxmox host. One line is the inventory read. The other is the backup source, which reads the same host. The operator read it as two hypervisors. The two rows also share one React key. Each read can fail on its own, so both lines stay. Give each line a name that says the product and what is read, for example Proxmox: VMs and Proxmox: backups. The backup source name in records, the API and the Backups page does not change.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 With Proxmox configured the quiet panel lists Proxmox: VMs and Proxmox: backups
- [x] #2 The count says what is counted: reads that answered, not hosts
- [x] #3 Every row has a unique key
- [x] #4 Stored backup source names are unchanged
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Reopened 2026-12-12: production shows Hypervisor: VMs. apps/server/src/index.ts builds its own inbox service for the production process and does not pass hypervisorLabel; only the app.ts fallback, which the tests use, does.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Live test (2026-12-15): the production Inbox's quiet panel lists Proxmox: VMs and Proxmox: backups.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Built earlier; the last criterion was seen in production on 2026-12-15.
<!-- SECTION:FINAL_SUMMARY:END -->
