---
id: TASK-95
title: 'Display blocks, phase 2: chart, diff, diagram, stat'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T17:43:26Z'
updated_date: '2026-12-11T22:38:50Z'
labels:
  - roadmap
  - assistant
milestone: m-3
dependencies:
  - TASK-92
references:
  - specs/041-display-blocks-phase-2/spec.md
ordinal: 94000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Metrics, diffs and graphs render in chat.

**Scope.** Four more display kinds; chart tokens from the design system; structured graphs with automatic layout for diagrams; one-column layouts for the pop-out.

**Proposal.** Scope comes from docs/design/assistant/capabilities.md (2026-12-11). Write the spec with Spec Kit when its turn comes. Dependencies are proposed, not operator decisions.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The four display kinds render from tool results
- [ ] #2 A diagram is built from a structured graph in a tool result, not from model-written text
- [ ] #3 Each display has a layout that works at pop-out width
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 041. Two sonnet dispatches: phase 1 (contracts and core), phase 2 (UI, tokens, web, screens). Orchestrator reviews after each.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Shows as the chart, diff, diagram and stat blocks (docs/design/product/SPEC.md section 11.11). Carries the three chart tokens as aliases of existing values and their pairs; the diff block uses the Diff view from TASK-101; diagrams are structured graphs (operator, decision 4) (docs/design/design-system/additions-proposal.md sections 3.1, 4.12).

2026-12-11: claimed under the wave 1 runbook, lane B, after TASK-93 merged (PR #49). Design calls in the spec: diff is a server-side field diff of two stored results of the same operation (show with against); chart on shadcn Chart with the additions 3.1 tokens; diagram on React Flow with dagre, read-only, with a text list.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Phase 1 (T001-T004, commits 7b91a14..): chart/stat/diff/diagram payloads and projectors in packages/core/src/app/operations/display-kinds.ts (chart from get_backup_subject recent sizes, no invented threshold; stat counts from list_vms/list_plans/list_backups; diagram node->VM from list_vms and step flow from get_plan, 60-node cap; diff a field diff of two stored results of one operation, against = older side, 400-line cap). Property test extended; show stays strict with against for diff only. served= from the implementer's report.
<!-- SECTION:NOTES:END -->
