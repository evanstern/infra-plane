---
id: TASK-135
title: 'Backups: a list of skipped disks, a size warning and fleecing'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-12T10:37:00Z'
labels: []
dependencies: []
priority: high
ordinal: 126000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Some disks must never be in a backup, and the app records neither which nor why. A very large backup gives no warning. A backup to a slow storage stalled the disk writes of a running VM. Operator answers 2026-12-12: the skip list is a check without new rights, the root-only marking step is documented, and a backup estimated above a configurable limit (default 200 GB) needs an explicit override. Spec: specs/081-backup-skip-and-size
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Skipped disks are configurable in a file and in the app, each with a reason
- [ ] #2 A backup plan is refused when a listed disk is not marked in the hypervisor, with the command that marks it
- [ ] #3 A backup estimated above a configurable limit, default 200 GB, cannot be approved without an explicit override
- [ ] #4 Backups can use a fleecing storage
- [ ] #5 The docs describe the skip list, the root-only step, the limit and fleecing
<!-- AC:END -->
