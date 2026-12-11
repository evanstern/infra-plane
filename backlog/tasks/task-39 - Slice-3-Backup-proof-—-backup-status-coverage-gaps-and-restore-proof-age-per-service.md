---
id: TASK-39
title: >-
  Slice 3: Backup proof — backup status, coverage gaps and restore-proof age per
  service
status: Done
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T17:04:00Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-0
dependencies: []
priority: high
ordinal: 38000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The operator sees, per service, when its backup last ran, whether it verified, its size trend, and how old its last proven restore is. Services with data but no backup are flagged.

**Scope (from the design research feature map):**
- Backup dashboard: last run, size trend, verify status, restore-proof age (H1).
- Backup-gap finder: named volumes and databases with no backup mechanism (H3).
- Restore proof is a recorded fact with a date, not a claim in prose.
- Q&A can cite backup state as live state (ADR-0007).

**Builds on:** the operator's slice order (TASK-5: inventory, then cited Q&A, then backup proof); the record store (ADR-0011); the write gate (ADR-0009) for any action; the context-source port.

**New ports or adapters:** a backup-status source port and a first adapter that reads backup job results; a restore-proof record type.

**Open questions for the spec:**
- How backup jobs report results: log files, an exit-status record, or the backup tool's API.
- The gap finder needs volume and database inventory. Bring the container-runtime adapter (TASK-45) into this slice, or ship this slice after TASK-45.
- Which write action, if any, this slice carries in full (ADR-0004), for example 'run a backup now'.

**Readiness:** buildable on APIs that exist today.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).

Spec: specs/030-backup-proof
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Spec phase: Contracts and ports
- [x] #2 Spec phase: Adapters
- [x] #3 Spec phase: Core service and gate
- [x] #4 Spec phase: Server wiring and surfaces
- [x] #5 Spec phase: Web
- [x] #6 Spec phase: Demo, docs and e2e
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Decisions 2026-12-11 by the operator (asked in session, before the spec):
- Sources: both. A backup-source port with two adapters: hypervisor VM backups through the hypervisor API, and an archive-directory adapter that reads per-service archives and their sha256 sidecars.
- Gap finder: declared now. Gaps are VMs with no hypervisor backup, plus configured services with no archive. Discovered volumes and databases come later with TASK-45.
- Write action: back up one VM now, through the plan/approve/apply gate (ADR-0009), with its task log streamed.
- Restore proof: an infra-plane record type (ADR-0011). The operator records a proof with evidence; restore drills (TASK-40) later write the same record.
- Spec number 030.

2026-12-10: spec set complete (spec, plan, research, data model, contracts, quickstart, tasks: 48 tasks in 6 phases). Plan: one sonnet-implementer per phase. No ADR superseded; extends ADR-0005/0007/0009/0011.

Advisor: phase=unscheduled-spec-set-review served=claude-fable-5-2 outcome=adopted

2026-12-10: review fixes. Phase 1 ends green (backup cases gated on capabilities). vm.backup gets its own step deadline (R11). Archive hashing finishes any file it starts. Proxmox endpoints to be verified first in T015. FR coverage table added.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

spec-bridge sync: Contracts and ports: 12/12 · Adapters: 0/7 · Core service and gate: 0/9 · Server wiring and surfaces: 0/9 · Web: 0/6 · Demo, docs and e2e: 0/5

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

spec-bridge sync: Contracts and ports: 12/12 · Adapters: 7/7 · Core service and gate: 0/9 · Server wiring and surfaces: 0/9 · Web: 0/6 · Demo, docs and e2e: 0/5

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

spec-bridge sync: Contracts and ports: 12/12 · Adapters: 7/7 · Core service and gate: 9/9 · Server wiring and surfaces: 0/9 · Web: 0/6 · Demo, docs and e2e: 0/5

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

spec-bridge sync: Contracts and ports: 12/12 · Adapters: 7/7 · Core service and gate: 9/9 · Server wiring and surfaces: 9/9 · Web: 0/6 · Demo, docs and e2e: 0/5

2026-12-10: Phase 4 review — mutation check: renaming the record_proof audit tool fails 3 route tests; dropping the flaggedOnly filter fails surfaces.test.ts. Tests guard behaviour although the implementer did not run most red first.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

2026-12-10: Phase 5 review — demo stack checked in the browser, dark and light: Backups page order and flags, subject page, proof recorded (unproven cleared), Back up now plan approved and applied with task log, new backup shown live. Added T049 (proof outcome says succeeded, form says passed). Dev server (pnpm dev) fails on main too: Vite 'Tsconfig not found @infra-plane/config/tsconfig/base.json' — pre-existing, not this branch.

spec-bridge sync: Contracts and ports: 12/12 · Adapters: 7/7 · Core service and gate: 9/9 · Server wiring and surfaces: 9/9 · Web: 6/6 · Demo, docs and e2e: 0/6

Phase 6 (T044–T049) dispatched.
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

spec-bridge sync: Contracts and ports: 12/12 · Adapters: 7/7 · Core service and gate: 9/9 · Server wiring and surfaces: 9/9 · Web: 6/6 · Demo, docs and e2e: 6/6. Phase 6 verified by orchestrator: pnpm check 91/91, denylist clean, only removed test line is the gallery count (D20). Implementer ran pnpm e2e 26/26 and backups.spec in light and dark. Done flip held until the wiki re-pin and PR CI.

Re-ground: no-op. grounding-wiki plan reports 'not a corpus: docs/wiki/INDEX.md missing'; this repo has no docs/wiki on the branch or on main, so no note pins any TASK-39 source.

CI e2e failure on PR #37 (D24 fixture-age race: db archive inside the 60 s in-progress window). Fix dispatched.
Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5

CI evidence: PR #37 run 48816168298 green at 3e472be/9596524 (check, e2e, gitleaks, deny-list). Token-check report regenerated and committed on operator instruction.

spec-bridge sync: Contracts and ports: 12/12 · Adapters: 7/7 · Core service and gate: 9/9 · Server wiring and surfaces: 9/9 · Web: 6/6 · Demo, docs and e2e: 6/6 — status In Progress → Done
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
All spec tasks complete (Contracts and ports: 12/12 · Adapters: 7/7 · Core service and gate: 9/9 · Server wiring and surfaces: 9/9 · Web: 6/6 · Demo, docs and e2e: 6/6). Derived Done by spec-bridge sync.
<!-- SECTION:FINAL_SUMMARY:END -->
