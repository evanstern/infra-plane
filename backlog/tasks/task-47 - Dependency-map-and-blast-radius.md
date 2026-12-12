---
id: TASK-47
title: Dependency map and blast radius
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T01:21:30Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-1
dependencies:
  - TASK-45
ordinal: 46000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The operator can ask what breaks if a host, share or network goes away, and every write plan shows its blast radius.

**Scope (from the design research feature map):**
- Dependency map: shared storage, shared network namespaces, service dependencies (B3).
- Network topology diagram generated from inventory (B4).
- Blast radius shown on plans (feeds ADR-0009 plan format).

**Builds on:** inventory (TASK-45) and the plan format.

**Open questions for the spec:**
- Which dependencies are discovered and which are declared.

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Phase 1: dependency contracts, catalog dependsOn, plan blastRadius
- [x] #2 Phase 2: sources, graph, blast radius, plan_change stores it, operations
- [x] #3 Phase 3: catalog adapters, demo data, wiring, HTTP routes
- [x] #4 Phase 4: blast radius list on plan page and block, Dependencies tab, Depends on rows
- [x] #5 Phase 5: /estate/map with view handle and assist profile
- [x] #6 Phase 6: e2e and docs; CI check, e2e, gitleaks and deny-list green
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec set at specs/055-dependency-map (orchestrator-authored, on the recommended answer to the W2-OC-1 card: discover infrastructure links, declare service links in the catalog). One sonnet-implementer per phase or phase pair. Merges only after the operator answers the card.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives on the Dependencies tab, as the blast radius list on the plan page and plan block, and as the Estate map view (docs/design/product/SPEC.md sections 7.2, 8.1, 14.3). Carries the blast radius list (docs/design/design-system/additions-proposal.md section 4.6); the diagram block is TASK-95's.

Spec: specs/055-dependency-map

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phases 1-3 (T001-T008, 3fc4761..ebdaf4a), deviations D1-D11. Rulings: D4 accepted (HTTP stays operator-session; agents use MCP); host names in the runtime missing reason accepted. 2026-12-12 Evan asked for config-first flexibility (more adapters, fewer assumptions, docs for AI setup); recommendation posted: dependency sources each toggled in config (IP_DEPENDENCY_SOURCES), origin shown per edge.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
T008a, T009-T014 (7b8db3a..3a45c03), deviations D12-D19. Rulings: D13 accepted (map linked from Estate, no top-bar section); D15 follow-up (service form knownServices); AC 6 e2e proof rides CI.

2026-12-12 01:13Z Evan answered the W2-OC-1 card: 'Yes, all four' (config-first recommendations; for TASK-47: discover infrastructure links, declare service links, sources toggled in config).
<!-- SECTION:NOTES:END -->
