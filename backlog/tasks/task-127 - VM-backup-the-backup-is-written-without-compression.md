---
id: TASK-127
title: 'VM backup: the backup is written without compression'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T05:29:00Z'
updated_date: '2026-12-12T20:54:39Z'
labels:
  - proxmox
dependencies: []
priority: low
ordinal: 121000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found 2026-12-12 in live test 8, the first real VM backup. The Proxmox adapter starts the backup with the VM id, the storage and the mode only (packages/hypervisor-proxmox/src/backups.ts). Proxmox then uses its own default, which is no compression. The backup of a VM that uses 5.0 GiB took 5.0 GiB on the backup storage. Compression is a normal option of a Proxmox backup, and the backup storage of the first deployment is small.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A backup plan asks the hypervisor for compression by default
- [x] #2 A setting or a plan parameter can name another compression mode, or none
- [x] #3 The plan card states the compression mode in its expected result
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/107-backup-compression: hypervisor-neutral compression modes (zstd default, gzip, lzo, none), IP_BACKUP_COMPRESS default, vm.backup compress param in params/steps/fingerprint, Proxmox vzdump compress, expected result names the mode, docs.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Spec 107: vm.backup plans ask for zstd by default; IP_BACKUP_COMPRESS sets another default (zstd, gzip, lzo, none) and the plan's compress param overrides per run; Proxmox sends vzdump compress (0 for none), the fake records it; the expected result and the plan card name the mode; new docs/backups.md and a deploy.md row. Deviations D1-D5 (fingerprint covers VM state only; no web backup form exists).
<!-- SECTION:FINAL_SUMMARY:END -->
