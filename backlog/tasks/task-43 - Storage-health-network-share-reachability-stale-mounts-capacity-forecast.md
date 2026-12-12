---
id: TASK-43
title: 'Storage health: network share reachability, stale mounts, capacity forecast'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T04:15:46Z'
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

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Storage port takes several adapters and instances; shares are entities grouped by instance in the tree; Settings lists instances
- [x] #2 Declared client mounts are probed; stale, missing, read-only and unreachable mounts show as checks on share and VM Health tabs and the Health report
- [x] #3 Remount is a gated plan (preview, approval, audit, Timeline event), built and tested against fakes only
- [x] #4 Capacity forecast for shares, volumes and VM disks with chart and fill date; storage.will-fill Inbox kind; Storage report
- [x] #5 First real storage adapter is the operator's pick, plus fakes; no adapter writes to the NAS
- [x] #6 Open questions Q-A, Q-B, Q-C answered by the operator
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 060 (specs/060-storage-health). Phases: 1 ADR-0032, contracts, ports, Capacity family; 2 adapters (fakes, Synology, SSH probe); 3 core (forecast, samples, service + check source, remount gate, ops, inbox, Q&A); 4 server/API; 5 web, e2e, docs. sonnet-implementer per phase (1+2 grouped, 4+5 grouped: recorded call). Q-A adapter, Q-B mount probe/remount, Q-C forecast asked by decision card 2026-12-12; building on recommended answers.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Assistant design: define the vendor-neutral Storage port here; the first adapter is the NAS's web API, read-only; its reads register as capabilities. (Proposed 2026-12-11, docs/design/assistant/capabilities.md.)

Product design (TASK-96): Lives on the Share page (Overview, Health, Dependencies, Changes), in the estate tree's shares group, in the Health report, and as inbox item kinds (docs/design/product/SPEC.md sections 4, 6.2, 7.2, 12). The capacity forecast uses the chart block and chart tokens (docs/design/design-system/additions-proposal.md section 3.1). Operator, 2026-12-11 (decision 3 in docs/decisions/task-96-product-ia.md): the Storage port must allow multiple storage adapters and/or instances. Design the port so that several adapters, and several instances of one adapter, can be configured at once; a share names its instance, the tree groups shares by instance, and Settings lists each instance.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(phases 1+2, T001-T007; served= from the implementer's report)

Operator answers 2026-12-12: Q-A Synology DSM read-only; Q-B SSH probe, remount by plan; Q-C linear trend, 90-day horizon. All match the build.
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(phase 3, T008-T012; served= from the implementer's report)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(phases 4+5, T013-T018; served= from the implementer's report)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(review fix: time-scaled capacity chart, legend, status wording; served= from the implementer's report)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(main merge after TASK-42, 68, 40, 56, reports; served= from the implementer's report)

2026-12-12 Proxmox API review: Proxmox pool capacity and history are carded as TASK-108; node and VM disk history as TASK-107.
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(main merge after TASK-64 and PR 61; served= from the implementer's report)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Storage health on two new ports (ADR-0032): a multi-instance Storage port (Synology DSM read-only, the operator's pick, plus a fake) and a Mount-probe port (SSH, read-only probe; remount through the gate as a plan, the operator's pick, plus a fake). Shares are entities (share:<instance>/<share>) with a Share page, an estate-tree Shares group per instance, and a Storage report. Mount and volume checks join the Health report as the storage check source. Capacity samples are infra-plane records; a linear 30-day fit with a 90-day horizon (the operator's pick) forecasts fill dates for shares, volumes and VM disks, shown on a time-scaled chart and as the storage.will-fill Inbox kind with the new Capacity family. Settings lists instances and probes. Deviations D1-D37 in specs/060-storage-health/deviations.md (DSM field names unverified live; no retention pruning since the store has no delete). Nothing touches a real NAS or host; a live probe or remount needs the operator's go-ahead.
<!-- SECTION:FINAL_SUMMARY:END -->
