---
id: TASK-48
title: 'Desired vs actual: repo registry vs disk vs running, and doc-vs-reality diffs'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T03:06:56Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-1
dependencies:
  - TASK-45
ordinal: 47000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** A three-way view shows what the IaC repo declares, what is on each host, and what is running. Documented facts that disagree with live state are listed.

**Scope (from the design research feature map):**
- Registry vs disk vs running reconciliation (B2).
- Doc-vs-reality diff (A3).

**Builds on:** inventory (TASK-45), the Akashic context source, live-state-wins (ADR-0007).

**New ports or adapters:** an IaC-repo source that reads the desired-state declarations.

**Open questions for the spec:**
- How a realm declares its service registry (ties to the adopter manifest, TASK-74).

**Readiness:** buildable on APIs that exist today.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Phase 1: drift contracts, runtime unit, desired-state port and contract suite
- [x] #2 Phase 2: fake, iac-dir and catalog adapters; docker unit label
- [x] #3 Phase 3: drift service, get_drift, drift.detected inbox kind, config, routes
- [x] #4 Phase 4: Drift report, stack section, service disagreements
- [x] #5 Phase 5: e2e and docs per adapter; CI check, e2e, gitleaks and deny-list green
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec set at specs/056-desired-vs-actual (orchestrator-authored on the config-first recommendation posted 2026-12-12). One sonnet-implementer per phase group. Merges only after the operator answers the card.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives in the matrix's In sync column, the Drift report, the Changes tab of a stack (three-way view), the Docs tab (documents that disagree with live state), and as the inbox item kind 'drift' under When you can (docs/design/product/SPEC.md sections 6.2, 7.1, 7.2, 7.3). Carries the Drift family; uses the Diff view from TASK-101 (docs/design/design-system/additions-proposal.md sections 1.2, 4.4).

Spec: specs/056-desired-vs-actual

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phases 1-3 (T001-T008, 2b93f65..a9f6cbd), deviations D1-D13. Rulings: D1-D4 accepted; data-model amended to match; phase 4 adds the Drift family and the drift.detected evidence body (D13), and gives the QA tool services drift.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phases 4-5 (T009-T012, 2342914..9473705), deviations D14-D20. 2026-12-12 01:13Z Evan answered the W2-OC-1 card: 'Yes, all four' (config-first recommendations for 47, 48, 44, 59). Follow-up: the loaded Estate page lacks the Reports link row (only in its loading fallback, since TASK-66).

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5
D21 fix (1f2fc5a): Estate shows the Reports links once loaded.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Desired vs actual (spec 056). A desired-state port with three adapters chosen in a sources file (IP_DESIRED_STATE_FILE): iac-dir reads Compose files from a repository checkout by path patterns, catalog reads declared placement from the service catalog, fake is the demo (IP_DESIRED_STATE=fake). A drift service joins declared, on-host and running per stack and unit; get_drift for agents; a drift.detected Inbox kind; /api/drift and /api/services/:name/disagreements; the Drift report at /estate/reports/drift, a stack Changes section and service Docs disagreements; the Drift status family. docs/desired-state.md has every key, an example and a verify step per adapter. Read only: nothing writes to a host or a repository.
<!-- SECTION:FINAL_SUMMARY:END -->
