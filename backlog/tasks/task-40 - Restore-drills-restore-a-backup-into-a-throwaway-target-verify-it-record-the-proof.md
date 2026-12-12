---
id: TASK-40
title: >-
  Restore drills: restore a backup into a throwaway target, verify it, record
  the proof
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T01:31:33Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-0
dependencies:
  - TASK-39
  - TASK-38
ordinal: 39000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Restores are rehearsed on a schedule. Each drill restores into a disposable VM or container, checks the result, and records a dated restore proof that the backup dashboard shows.

**Scope (from the design research feature map):**
- Automated restore drills on a schedule (H2).
- Restore-drill agent that writes the proof (AG6).

**Builds on:** Backup proof (TASK-39), the scheduler (TASK-38), the hypervisor port for throwaway targets, the write gate.

**New ports or adapters:** possibly the agent-runtime port (TASK-54) if an agent runs the drill.

**Open questions for the spec:**
- What counts as verified per data kind: file checksums, a database query, an app health check.
- Approval model for drills: approve each run, or approve a standing schedule once.

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A drill is a gated plan that restores a backup into an isolated throwaway target, checks it, records a proof and tears the target down
- [x] #2 The tear-down step runs even when an earlier step fails; a failed tear-down raises a drill.leftover inbox item with a clean-up plan
- [x] #3 The drill port refuses any target outside the configured pool or without the drill marker
- [x] #4 A drill.propose schedule proposes plans for stale or unproven declared subjects and never applies one
- [x] #5 The VM Backups tab shows a Drills section and drill proofs show by drill with a plan link
- [x] #6 The Proxmox adapter is proven against recorded fixtures; no live hypervisor write happens in this card
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 049 (specs/049-restore-drills): DrillTargetPort with drill-fake and drill-proxmox, drill.run/drill.cleanup action family with always-run teardown, drill proofs, drill.propose job (propose only), Drills section on the Backups tab, drill.leftover inbox kind, list_drills. Three phases dispatched to sonnet.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives on the Backups tab of the subject's VM or service and in the Backups report; adds the action 'schedule a drill' to the 'proof stale' and 'unproven' inbox items, and a schedule row on Agents (docs/design/product/SPEC.md sections 6.2, 7.2, 14.2). Uses the built Restore proof and Backup flag families as they are (docs/design/design-system/additions-proposal.md section 2).

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Operator answers 2026-12-12 01:13Z (decision cards): each drill is a plan you approve; restore with network links down; pass = boots plus declared file checks. All three match the spec.
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 3: Drills section sits below the Record restore proof form on the VM Backups tab; leftovers show only through the drill.leftover inbox item; list_drills is offered only when drills are configured (own golden, per ADR-0022 point 4). e2e/drills.spec.ts proven in CI only. Follow-up cards: TASK-105 database and app checks, TASK-106 service subjects and archive backups.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Restore drills (spec 049, ADR-0040), per the operator's answers: each drill is a plan you approve, the throwaway VM is restored with network links down, and a drill passes on boot, guest agent and declared file checks. DrillTargetPort with drill-fake and drill-proxmox (pool range plus marker safety, fixture-proven, no live writes). Gate gains always-run steps; family drill.run (restore, start, check, record, teardown) and drill.cleanup. Drill proofs carry author {kind: drill, planId}. Job drill.propose (record) proposes plans and never applies. Inbox: drill.leftover, and Plan a drill on backup.unproven. Operation list_drills, API /api/drills, Drills section on the VM Backups tab. Config IP_DRILL, IP_DRILL_VMID_RANGE, IP_DRILL_NODE, IP_DRILL_STORAGE, IP_DRILLS_FILE; demo IP_DRILL=fake. pnpm check 150/151 (store-postgres no-Docker baseline).
<!-- SECTION:FINAL_SUMMARY:END -->
