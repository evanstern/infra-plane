---
id: TASK-65
title: VM console and resource views
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T07:41:37Z'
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

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Resources tab shows allocation and CPU, memory, disk IO and network history with right-sizing hints
- [x] #2 In-app console: operator-only, audited open and close, proxied so no hypervisor credential or address reaches the browser
- [x] #3 Disk expansion is a gated plan that refuses shrink; built and tested against fakes only
- [x] #4 GPU passthrough status from the VM config and transcode load from the operator's media-server pick
- [x] #5 New hypervisor reads and actions are capability-gated; an adapter without them still passes the contract suite
- [x] #6 Open questions Q-A (console sign-in) and Q-B (transcode source) answered by the operator
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 062 (specs/062-vm-console-resources). Phases: 1 ADR-0034, contracts, port additions, fakes, media port; 2 Proxmox additions + Emby; 3 core (views, right-sizing, disk-grow gate, console sessions, ops); 4 server/API incl. websocket proxy; 5 web, e2e, docs. sonnet-implementer per phase (1+2 grouped, 4+5 grouped: recorded call).
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Assistant design: add metrics, storage and task-history reads to the hypervisor port; they feed the chart and log displays. (Proposed 2026-12-11, docs/design/assistant/capabilities.md.)

Product design (TASK-96): Lives on the VM page: a Resources tab, the console as a header action at full size, and disk expansion as an action that makes a plan (docs/design/product/SPEC.md sections 7.2, 14.3). Uses the chart block and chart tokens from TASK-95 (docs/design/design-system/additions-proposal.md section 3.1).

Operator answer 2026-12-12: Q-A = console-only Proxmox user with ticket login (password in Vaultwarden). Evidence: Proxmox forum threads report vncwebsocket 401 with API tokens (research R1).

Operator answer 2026-12-12: Q-B = media-server port, Emby first; GPU passthrough from the VM's hypervisor config.
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(phases 1+2, T001-T006; served= from the implementer's report)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(phase 3, T007-T010; served= from the implementer's report)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(merge-readiness: layout fix, origin/main merge, fixes; served= from the implementer's report)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
VM Resources tab (allocation, four charts, hints, devices, transcodes), operator-only audited console over a same-origin websocket proxy, gated vm.disk.grow plan that refuses shrink, capability-gated port additions with fake and Proxmox adapters, Emby media-server port. Merge-readiness: disk rows stack so Grow disk wraps at 390 px; origin/main merged (union); vm.disk.grow added to the risk table as unguarded; console frames are held until the listener attaches (first RFB frame was lost with a Postgres audit store); grow form shows the server refusal. pnpm check green except the known store-postgres (no Docker) and root lint on docs/design/chat/round-1/src/base.css. e2e vm-resources and gallery pass against a native demo stack. Screenshots in lane-d-console/.
<!-- SECTION:FINAL_SUMMARY:END -->
