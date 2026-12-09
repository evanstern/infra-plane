---
id: TASK-7
title: 'Slice 1: VM inventory and lifecycle actions'
status: Done
assignee: []
created_date: '2026-12-09T05:33:00Z'
updated_date: '2026-12-09T07:00:00Z'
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

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Spec phase: Setup (Shared Infrastructure)
- [x] #2 Spec phase: Foundational (Blocking Prerequisites)
- [x] #3 Spec phase: User Story 1 - See what is running (Priority: P1) 🎯 MVP
- [x] #4 Spec phase: User Story 2 - Power a VM with approval (Priority: P1)
- [x] #5 Spec phase: User Story 3 - Take and list snapshots (Priority: P2)
- [x] #6 Spec phase: User Story 4 - Roll back safely (Priority: P2)
- [x] #7 Spec phase: User Story 5 - Review what happened (Priority: P3)
- [x] #8 Spec phase: Polish & Cross-Cutting Concerns
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-09 plan phase: plan.md, research.md (Proxmox VE 9.3 API facts), data-model.md, contracts (hypervisor, record-store, identity ports; agent tools), quickstart.md. Operator decisions recorded as ADR-0012 (TypeScript, one process), ADR-0013 (OIDC operators with explicit group/allow-list; agent keys cannot approve; no break-glass), ADR-0014 (OCI image + Compose). Spec amended: record store down means no service; restart mid-apply records outcome unknown; QEMU only; explicit operator rule.

2026-12-09: tasks.md generated — 93 tasks in 8 phases (Setup, Foundational, US1–US5, Polish); phase ACs mirrored.

2026-12-09 implementation: Phase 1 done; Phase 2 done except T039 (dev mode). 44/93 tasks. Verified end to end on PostgreSQL 18 + fake OIDC issuer (sign-in, rendered shell, agent key via API). Fixed: append-only records now ordered by append sequence (false audit-chain breaks), contract case 5b.

2026-12-09 implementation complete except T093 (results recorded in the PR): 92/93 tasks. pnpm check 325 tests pass; Playwright quickstart walk (7 tests) passes on the demo stack; live browser walk of reboot, snapshot, rollback and audit tamper detection on the container image. Bugs fixed on the way: append-only ordering (false chain breaks), Postgres tx errors not mapped to port errors, memory-store query paging, plan_change entries not linked to their plan. Not verified: Proxmox adapter against a real host (live suite is opt-in), provider-specific notes in docs/deploy.md, release workflow. Known gap: audit tail truncation is not detected.

2026-12-09: PR #6 opened (https://github.com/evanstern/infra-plane/pull/6) with the T093 check results. 93/93 tasks.

2026-12-09: PR #6 merged (merged=true via GitHub API).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Slice 1 merged in PR #6 (merge commit 6d55287). Live VM inventory, gated power and snapshot actions (plan, operator approval, apply) on the UI and as MCP tools, a tamper-evident audit log with review and integrity check, Proxmox VE adapter plus fakes, Postgres and memory record stores, OIDC sign-in with agent keys, OCI image with Compose files and a release workflow. ADR-0012/0013/0014 ratified. 93/93 spec tasks. CI green: check (325 tests), Playwright quickstart walk, gitleaks, deny-list. Open follow-ups: Proxmox adapter not yet run against a real host (opt-in live suite); provider notes in docs/deploy.md untested; release workflow not yet run; audit tail truncation not detected; safety snapshots accumulate.
<!-- SECTION:FINAL_SUMMARY:END -->
