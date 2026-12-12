---
id: TASK-64
title: Snapshot delete and the risky-action snapshot guard
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T02:07:39Z'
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
**Outcome.** The operator can delete VM snapshots through the gate. Any risky plan takes a safety snapshot first, by policy rather than by hand-written steps, and safety snapshots do not pile up.

**Already built (slice 1, verified against main at 5d2bffd).**
- Snapshot list, `snapshot.create` and `snapshot.rollback` exist as plan kinds (`packages/contracts/src/plans.ts`).
- A rollback plan already takes an `ip-safety-<hex>` snapshot first. This is hard-coded in the `snapshot.rollback` case of `packages/core/src/app/gate.ts`.
- `vm.backup` came with slice 3 (TASK-39). It runs in snapshot mode and takes no safety snapshot.

**Scope.**
- Add `snapshot.delete` as a plan kind, through the gate, with a destructive warning on the plan card. The hypervisor port and the Proxmox adapter gain the operation behind a capability flag, and the fake and the contract suite gain it too. The assistant design note (docs/design/assistant/capabilities.md, "Hypervisor, deeper") assigns this kind to this card.
- Turn the safety snapshot into a guard. Each plan kind declares whether it is risky, and the gate adds the safety step to any risky plan. Rollback becomes the first user of the guard, and its behaviour does not change.
- Add a retention rule for `ip-safety-*` snapshots (count or age), applied through `snapshot.delete` plans. Never delete them silently.
- Show safety snapshots apart from operator snapshots on the VM page.

**Builds on:** slice 1 (hypervisor port, write gate, task log) and the plan-card destructive warning.

**Open questions for the spec.**
- Which current kinds count as risky beyond rollback. Shutdown and reboot change no disk state.
- Which future kinds should declare risk. Candidates are disk expansion (TASK-65) and any VM config change.
- Whether retention runs only as an operator-approved plan or also as a scheduled job under an agent key.
- Whether the guard also applies when an agent's plan is applied by key.
- If the capability registry (TASK-90) lands first, define `snapshot.delete` there instead of in apps/mcp.

**Readiness:** buildable on APIs that exist today.

**Placeholder.** Rescoped 2026-12-11 after TASK-39 merged and the assistant capability cards landed. Write the spec with Spec Kit when its turn comes. Dependencies are proposed, not operator decisions.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 snapshot.delete is a destructive gated plan (one or more names of one VM), approved only on the plan page, with drift when a name is gone
- [ ] #2 The hypervisor port, Proxmox adapter, fake and contract suite support snapshot delete behind a capability flag
- [ ] #3 Risky actions are declared in one table and the gate adds the safety snapshot step to every risky plan; rollback's steps are unchanged
- [ ] #4 A snapshots.propose-cleanup schedule proposes delete plans for safety snapshots past the keep rule and never applies one
- [ ] #5 The Snapshots tab shows safety snapshots apart, with plan links, the keep-rule marker, Delete and Plan clean-up
- [ ] #6 No live hypervisor write happens in this card; the Proxmox delete is proven against fixtures
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 050 (specs/050-snapshot-guard): snapshot.delete through the gate (destructive, multi-name), RISKY_ACTIONS guard applied by the gate (rollback first user, unchanged), safety snapshot fields and keep rule, snapshots.propose-cleanup job (propose only), Snapshots tab with safety group. Two phases dispatched to sonnet.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Rescoped 2026-12-11. Snapshot create and rollback, and a hard-coded safety snapshot before rollback, shipped in slice 1. Snapshot delete comes from docs/design/assistant/capabilities.md. TASK-39 merged as PR #37.

Product design (TASK-96): Lives on the VM page's Snapshots tab (safety snapshots apart) and as the snapshot guard on the plan page; snapshot delete is a destructive plan, approved only on the plan page, never in chat (docs/design/product/SPEC.md sections 7.2, 8.1, 8.2). No new family; uses the built plan card.

Operator answers 2026-12-12 02:01Z (decision cards): risky = rollback plus future disk/config kinds; clean-up = schedule proposes, operator approves. Both match spec 050.
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->
