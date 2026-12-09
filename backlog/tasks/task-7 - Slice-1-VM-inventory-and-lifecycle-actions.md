---
id: TASK-7
title: 'Slice 1: VM inventory and lifecycle actions'
status: In Progress
assignee: []
created_date: '2026-12-09T05:33:00Z'
updated_date: '2026-12-09T05:47:00Z'
labels:
  - slice
  - hypervisor
dependencies: []
ordinal: 7000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
First vertical slice (ADR-0004), chosen 2026-12-09 under TASK-5. Live inventory from the hypervisor (node, VMs, state, CPU, RAM, disk, uptime) and a live task log per VM. Start, graceful shutdown and reboot. Snapshot create, list and rollback; a rollback plan first snapshots the current state. Every write goes through plan_change and apply_change (ADR-0009). Everything is available in the UI and as MCP tools, with audit and plan records (ADR-0011). The first hypervisor adapter is Proxmox VE. Builds the shared foundations: API, UI shell, sign-in, MCP server, record store, audit and the write gate. Tech stack, sign-in and deployment are decided as ADRs in this slice's PR.

Spec: specs/001-vm-lifecycle
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-09 plan phase: plan.md, research.md (Proxmox VE 9.3 API facts), data-model.md, contracts (hypervisor, record-store, identity ports; agent tools), quickstart.md. Operator decisions recorded as ADR-0012 (TypeScript, one process), ADR-0013 (OIDC operators with explicit group/allow-list; agent keys cannot approve; no break-glass), ADR-0014 (OCI image + Compose). Spec amended: record store down means no service; restart mid-apply records outcome unknown; QEMU only; explicit operator rule.
<!-- SECTION:NOTES:END -->
