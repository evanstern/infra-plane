---
id: TASK-107
title: 'Proxmox metrics adapter: node and VM history from rrddata'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-12T02:53:10Z'
updated_date: '2026-12-12T20:19:15Z'
labels:
  - proxmox
  - roadmap
  - placeholder
dependencies:
  - TASK-66
ordinal: 105000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The metrics-source port gets a Proxmox adapter, so CPU, memory, disk and network load for nodes and VMs come straight from the hypervisor, with history, and no monitoring agent is needed.

**Why.** Proxmox keeps round-robin history for every node and guest (`GET /nodes/{node}/rrddata`, `GET /nodes/{node}/qemu/{vmid}/rrddata`, timeframes hour to year). infra-plane does not read it today; host load comes only from Beszel (`packages/metrics-beszel`). This follows the adapter rule: one more adapter on an existing port, chosen in config, with a docs page and a fake.

**Scope.**
- `metrics-proxmox` adapter for the metrics-source port (ADR-0027, spec 045), reading `rrddata` with the existing read-only API token.
- Config key to pick it alongside or instead of Beszel; docs page with an example and how to verify.
- The history it returns is the data TASK-65 (resource views, right-sizing hints) and TASK-43 (capacity forecast) need.

**Open questions for the spec:**
- Does the port need a history call, or only current samples? Beszel's port shape is current-load only.
- Which token privilege is enough (`Sys.Audit` and `VM.Audit`)?

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/106-hypervisor-load, ADR-0090: hypervisor port capabilities load (currentLoad) and nodeMetrics (nodeResources, nodeMetrics); Proxmox + fake; metrics-hypervisor adapter as a health source of kind hypervisor; HostSample.entity; get_node_resources/get_node_metrics; node Resources tab; docs. Built on the recommended option of the corrected decision card (health source + node history).
<!-- SECTION:PLAN:END -->
