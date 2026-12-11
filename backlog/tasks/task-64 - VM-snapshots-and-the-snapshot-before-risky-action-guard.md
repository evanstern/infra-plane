---
id: TASK-64
title: VM snapshots and the snapshot-before-risky-action guard
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T02:43:00Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-4
dependencies: []
ordinal: 63000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The operator can create, list and roll back VM snapshots, and risky plans take a snapshot first.

**Scope (from the design research feature map):**
- Snapshots and an automatic snapshot guard (C2).

**Builds on:** slice 1 (hypervisor port, write gate, task log).

**New ports or adapters:** new hypervisor port operations.

**Open questions for the spec:**
- Which actions count as risky.

**Readiness:** buildable on APIs that exist today.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->
