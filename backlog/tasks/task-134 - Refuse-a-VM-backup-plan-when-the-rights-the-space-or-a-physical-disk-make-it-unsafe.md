---
id: TASK-134
title: >-
  Refuse a VM backup plan when the rights, the space or a physical disk make it
  unsafe
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T10:04:00Z'
updated_date: '2026-12-16T05:18:00Z'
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
- [x] #1 A plan is refused, with the missing privilege and path, when the token lacks VM.Backup on the VM or Datastore.AllocateSpace on the storage
- [x] #2 A plan is refused, with both sizes, when the backup could need more space than the storage has free
- [x] #3 A plan is refused, with the disk names, when a physical disk would be included
- [x] #4 A safe backup is still planned and applied as before
- [x] #5 docs/deploy.md describes the three refusals and how to resolve each
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Read-only run of the built check against a real Proxmox VE 8.4 with the app's own token, 2026-12-12: a VM with a physical disk refused, four VMs refused on the small storage, all others allowed. Gate failures in pnpm check come from main (inbox test options and a fixed date in log-drafts.test.ts); the fixes are in open PRs 90 and 91.

Live test 14 (2026-12-15): a safe backup was planned, approved and applied in production, compressed with zstd, and finished OK.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Built earlier; the last criterion was proven by a live backup on 2026-12-15.
<!-- SECTION:FINAL_SUMMARY:END -->
