---
id: TASK-134
title: >-
  Refuse a VM backup plan when the rights, the space or a physical disk make it
  unsafe
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-12T10:04:00Z'
labels:
  - backups
dependencies: []
priority: high
ordinal: 126000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found 2026-12-12 in production. The vm.backup precheck only tests that the storage exists. So a plan without VM.Backup was approved and failed at run time, a plan to a small storage filled the hypervisor's root disk, and a VM with a 4 TB physical disk attached could be planned. Operator yes 2026-12-12: refuse at plan time, with the reason. The app never grants itself rights. Spec: specs/079-backup-prechecks
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A plan is refused, with the missing privilege and path, when the token lacks VM.Backup on the VM or Datastore.AllocateSpace on the storage
- [ ] #2 A plan is refused, with both sizes, when the backup could need more space than the storage has free
- [ ] #3 A plan is refused, with the disk names, when a physical disk would be included
- [ ] #4 A safe backup is still planned and applied as before
- [ ] #5 docs/deploy.md describes the three refusals and how to resolve each
<!-- AC:END -->
