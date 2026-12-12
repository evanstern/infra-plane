---
id: TASK-65
title: VM console and resource views
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T02:53:24Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-4
dependencies:
  - TASK-66
ordinal: 64000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** A VM page has an in-app console and shows resource use against allocation, with right-sizing hints.

**Scope (from the design research feature map):**
- Web console (C3).
- Resource views and right-sizing hints (C4).
- Disk expansion through the gate (C5).
- GPU passthrough status and transcode load (C8).

**Builds on:** slice 1 and the metrics source (TASK-66).

**Open questions for the spec:**
- Whether console access works with API-token auth on current Proxmox (open research question).

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Assistant design: add metrics, storage and task-history reads to the hypervisor port; they feed the chart and log displays. (Proposed 2026-12-11, docs/design/assistant/capabilities.md.)

Product design (TASK-96): Lives on the VM page: a Resources tab, the console as a header action at full size, and disk expansion as an action that makes a plan (docs/design/product/SPEC.md sections 7.2, 14.3). Uses the chart block and chart tokens from TASK-95 (docs/design/design-system/additions-proposal.md section 3.1).

2026-12-12 Proxmox API review: resource history can come from the new Proxmox metrics adapter (TASK-107, rrddata). Console research: `vncproxy`/`termproxy` plus `vncwebsocket`; check whether an API token (not a ticket) may open them.
<!-- SECTION:NOTES:END -->
