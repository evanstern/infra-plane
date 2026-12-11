---
id: TASK-101
title: Design-system additions shared by the product screens
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T19:44:33Z'
updated_date: '2026-12-11T20:29:01Z'
labels:
  - roadmap
  - foundation
  - design
milestone: m-1
dependencies: []
references:
  - docs/design/design-system/additions-proposal.md
  - docs/design/product/SPEC.md
ordinal: 100000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Signal gains the shared rules and pieces the product screens need, so that each feature slice adds only its own state family and components.

**Scope.** From docs/design/design-system/additions-proposal.md, the parts no feature card owns: the reserved-hue change that lets expired (Expiry) and down (Check) use the danger hue; the new icon keys; a fifth state-table rule on icons shared within a view, with the icon changes it asks of the built Backup flag family; the Diff view; the count-as-text pattern; the gallery sections and README entries for the new patterns. State families and feature components land with the cards the proposal names.

**Proposal.** Scope comes from docs/design/product/SPEC.md (2026-12-11), written against docs/decisions/task-96-product-ia.md. Write the spec with Spec Kit when its turn comes. Dependencies are proposed, not operator decisions.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The token check accepts expired and down on the danger hue and still fails any other new state on danger or amber
- [ ] #2 The Diff view shows a removed line with a strike-through and a gutter mark, uses no red or amber, and its pairs are declared and pass in both themes
- [ ] #3 The check fails when two solid-rung states that one view shows together share an icon, and the built table passes it
- [ ] #4 The gallery shows each new pattern in both themes and the README documents it
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 031 (specs/031-signal-shared-additions): spec, plan, tasks. Phases: 1 gate (rule 5, danger names, icon changes), 2 Diff view and count as text, 3 gallery, README, report, screenshots. One sonnet dispatch for all three phases (grouped: small, adjacent, same package; recorded call).
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Claimed 2026-12-11 by the lane A orchestrator, product build sweep wave 1 (docs/design/product-build-sweep-2026-12-11-runbook.md). Spec 031. Branch claude/project-thread-moenit, worktree .worktrees/task-101.

Q5 (SPEC section 17) answered by the operator 2026-12-11 20:27Z by decision card: all four Backup flag icon changes (verification failed FileX, restore failed ShieldX, unproven ShieldQuestion, size drop TrendingDown).
<!-- SECTION:NOTES:END -->
