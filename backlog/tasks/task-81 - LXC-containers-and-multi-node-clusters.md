---
id: TASK-81
title: LXC containers and multi-node clusters
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T02:53:24Z'
labels:
  - placeholder
  - roadmap
  - parked
milestone: m-7
dependencies: []
ordinal: 80000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** infra-plane manages system containers and clusters with more than one hypervisor node.

**Scope (from the design research feature map):**
- LXC and multi-node awareness for larger adopters (C9).

**Builds on:** the hypervisor port.

**Readiness:** speculative or a large investment.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Parked. When picked up: a cluster level and system containers in the estate tree, and a node page per node (docs/design/product/SPEC.md sections 5.5, 14.3). No design-system additions.

2026-12-12 Proxmox API review: for multi-node, also read cluster and HA state (`GET /cluster/status`, `GET /cluster/ha/resources`, `/cluster/ha/status/current`). The adapter filters `/cluster/resources` to qemu today; LXC lives under `/nodes/{node}/lxc`.
<!-- SECTION:NOTES:END -->
