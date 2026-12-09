---
id: TASK-5
title: Pick the first vertical feature slice
status: To Do
assignee: []
created_date: '2026-12-09T03:48:00Z'
updated_date: '2026-12-09T05:33:00Z'
labels:
  - planning
dependencies: []
ordinal: 5000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Per ADR-0004, choose the first slice to build in full (UI, API, MCP tools, write actions behind ADR-0009, audit). Candidates come from the design research feature map.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The first slice is named, with its reason, in the task notes
- [ ] #2 A Spec Kit spec is started for it
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Chosen 2026-12-09 by the operator: slice A, VM inventory and lifecycle actions (Proxmox first) -> TASK-7. Reason: it builds the write gate, audit, record store, MCP server and UI against small, mostly reversible writes. It also gives later slices (cited Q&A, then backup proof) a live-state source. Order after it: B cited Q&A, then C backup proof.
<!-- SECTION:NOTES:END -->
