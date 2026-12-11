---
id: TASK-43
title: 'Storage health: network share reachability, stale mounts, capacity forecast'
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T17:43:26Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-0
dependencies:
  - TASK-66
ordinal: 42000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The operator sees share health and stale mounts, can remount through the gate, and sees when storage will fill.

**Scope (from the design research feature map):**
- NAS and network-share health, stale-mount detection and remount (H10).
- Storage capacity forecasting for shared storage and VM disks (H8).

**Builds on:** the health view's metrics source (TASK-66), the write gate for remounts.

**New ports or adapters:** a storage-appliance adapter.

**Open questions for the spec:**
- Forecast method and horizon.

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Assistant design: define the vendor-neutral Storage port here; the first adapter is the NAS's web API, read-only; its reads register as capabilities. (Proposed 2026-12-11, docs/design/assistant/capabilities.md.)
<!-- SECTION:NOTES:END -->
