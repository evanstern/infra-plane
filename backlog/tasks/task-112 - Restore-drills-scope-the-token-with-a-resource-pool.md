---
id: TASK-112
title: 'Restore drills: scope the token with a resource pool'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T02:54:00Z'
updated_date: '2026-12-13T03:23:00Z'
labels:
  - debt
dependencies: []
priority: high
ordinal: 106000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found 2026-12-12 by reading the Proxmox VE 8.4 source. When a VM is destroyed, Proxmox removes every permission set on that VM's own path. docs/restore-drills.md advises scoping the token's extra rights to the drill id range. With that set-up the first drill passes, its tear-down removes the permission on the lowest id, and the next drill is refused. A resource pool keeps its permissions: the adapter restores into a named pool and the rights are set on the pool. This must be done before drills run on a schedule.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 An optional setting names a resource pool, and the restore passes it to the hypervisor
- [x] #2 Two drills in a row pass when the token holds its drill rights on the pool only
- [x] #3 docs/restore-drills.md lists the exact rights for the pool, the storages, the source VM and the bridge, and warns that per-VM permissions are removed at tear-down
- [x] #4 An optional setting limits the memory of the throwaway VM
- [x] #5 A restored VM with a passthrough device is never started
- [x] #6 The restore has its own, longer time budget
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Spec: specs/080-drill-pool-and-memory. Operator yes 2026-12-12, including the memory limit. Scope added from the failed drill of a large VM: passthrough devices and the restore time budget.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Two drills in a row are proven against the fixture. The pool rule was checked against the Proxmox VE 8.4 source on a real host. A drill on the real host with the pool is still to do: it needs the pool and its rights, which the operator must approve.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged and live in production since 2026-12-12. The first drills and backups on the real host are tests 14 to 16 of the live test plan.
<!-- SECTION:FINAL_SUMMARY:END -->
