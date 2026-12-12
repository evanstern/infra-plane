---
id: TASK-108
title: Proxmox storage capacity source
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T02:53:12Z'
updated_date: '2026-12-12T21:31:52Z'
labels:
  - proxmox
  - roadmap
  - placeholder
dependencies: []
ordinal: 106000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The operator sees each Proxmox storage pool's size, use and free space, and that data feeds the capacity forecast.

**Why.** `GET /nodes/{node}/storage` with status, and `GET /nodes/{node}/storage/{storage}/status` and `/rrddata`, report capacity and its history per pool. The backups adapter already lists storage (`packages/hypervisor-proxmox/src/backups.ts`) but only to find backup content, not capacity.

**Scope.**
- Read capacity per pool (total, used, available, active, shared) through the hypervisor port or a storage source, behind a capability flag; fake and contract suite gain it.
- Surface it to TASK-43's storage health and capacity forecast.

**Open questions for the spec:**
- Hypervisor port capability or a separate storage-source port? Weigh against TASK-43's storage-appliance adapter.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Each enabled Proxmox storage pool shows as a storage volume with total, used and free, health checks and the capacity forecast
- [x] #2 The forecast backfills from the hypervisor's storage history when local samples are too few
- [x] #3 Storage file kind proxmox reads through the configured Proxmox connection; wrong set-up refuses start-up naming docs/storage.md
- [x] #4 Fake and contract suite cover the history capability; docs/storage.md documents the kind and its rights
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/108-proxmox-storage, ADR-0091 (operator pick: storage port, Proxmox adapter): pools as storage-port volumes, optional history capability for forecast backfill, storage file kind proxmox through the hypervisor connection, fake history, docs.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Operator pick 2026-12-12 20:51Z: storage port, Proxmox adapter.
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Spec 108 / ADR-0091: createProxmoxStorage (hypervisor-proxmox) serves pools as storage-port volumes (shared once, local per node, disabled left out), optional storage-port history capability (rrddata month) used by forecast() to backfill when local samples are too few; storage file kind proxmox via the IP_PVE_* connection; fake history; docs/storage.md. Deviations D1-D4.
<!-- SECTION:FINAL_SUMMARY:END -->
