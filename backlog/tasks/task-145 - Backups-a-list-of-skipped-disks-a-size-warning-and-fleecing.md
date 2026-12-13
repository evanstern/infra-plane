---
id: TASK-145
title: 'Backups: a list of skipped disks, a size warning and fleecing'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T11:05:00Z'
updated_date: '2026-12-13T03:23:00Z'
labels: []
dependencies: []
priority: high
ordinal: 136000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Some disks must never be in a backup, and the app records neither which nor why. A very large backup gives no warning. A backup to a slow storage stalled the disk writes of a running VM. Operator answers 2026-12-12: the skip list is a check without new rights, the root-only marking step is documented, and a backup estimated above a configurable limit (default 200 GB) needs an explicit override. Spec: specs/081-backup-skip-and-size
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Skipped disks are configurable in a file and in the app, each with a reason
- [x] #2 A backup plan is refused when a listed disk is not marked in the hypervisor, with the command that marks it
- [x] #3 A backup estimated above a configurable limit, default 200 GB, cannot be approved without an explicit override
- [x] #4 Backups can use a fleecing storage
- [x] #5 The docs describe the skip list, the root-only step, the limit and fleecing
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Advisor: phase=unscheduled-pre-implementation served=claude-fable-5-2 outcome=adopted

This card was TASK-135 in the first commits and in the branch name; another card took that number on main.

Proven against fixtures. On a real Proxmox VE 8.4 host: the token holds Datastore.AllocateSpace on the fleecing storage, and setting backup=0 on a disk as root worked on a running VM. A backup with fleecing is still to do.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged and live in production since 2026-12-12. The first drills and backups on the real host are tests 14 to 16 of the live test plan.
<!-- SECTION:FINAL_SUMMARY:END -->
