---
id: TASK-130
title: 'Backups tab: a backup with a passed restore proof still reads unverified'
status: To Do
assignee: []
created_date: '2026-12-12T06:17:00Z'
labels:
  - web
  - bug
dependencies: []
priority: low
ordinal: 123000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found 2026-12-12 in live test 9, the first real restore drill. The drill of a VM backup passed and wrote a restore proof. On the VM's Backups tab the Recent backups row of that same backup still shows the badge unverified in the Verification column, directly above the proof that says passed. The column shows the verification state that the backup source reports (packages/core/src/domain/backups.ts, Verification; packages/hypervisor-proxmox/src/backups.ts, verificationOf). A plain directory storage reports none, so every backup there reads unverified for ever. The operator reads the badge as the answer to: was this backup proven?
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A backup row shows that a restore proof exists for that backup, with its outcome
- [ ] #2 The source's own verification state has a label that cannot be read as the restore result
- [ ] #3 A source that never reports verification does not show a warning-style badge for that reason alone
<!-- AC:END -->
