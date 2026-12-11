---
id: TASK-79
title: Network discovery and external source-of-truth sync
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T02:43:00Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-1
dependencies:
  - TASK-45
ordinal: 78000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Unknown devices and services on the LAN are found and can be adopted or ignored. Adopters who already keep a source of truth can sync with it.

**Scope (from the design research feature map):**
- Auto-discovery of unknown devices and services (B5).
- Optional NetBox or Nautobot sync (B8).

**Builds on:** inventory (TASK-45).

**New ports or adapters:** a discovery adapter and a source-of-truth adapter.

**Open questions for the spec:**
- Scanning consent and scope.

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->
