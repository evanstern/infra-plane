---
id: TASK-95
title: 'Display blocks, phase 2: chart, diff, diagram, stat'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T17:43:26Z'
updated_date: '2026-12-11T22:49:17Z'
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
- [x] #1 The four display kinds render from tool results
- [x] #2 A diagram is built from a structured graph in a tool result, not from model-written text
- [x] #3 Each display has a layout that works at pop-out width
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

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Phase 2 (T005-T009, commits 222dcdb..a8a9a2c): chart tokens as aliases of --ic-accent, --fg, --ic-neutral with graphic pairs; check-tokens.mjs gains an aliases map (verifies each alias is declared exactly as mapped, then checks pairs on the target; no rule loosened); ChartBlock (shadcn Chart/Recharts 3.11.3), StatBlock (container-query two by two), DiffBlock (Diff view, folds past 24 lines), DiagramBlock (@xyflow/react 13.1.0 + @dagrejs/dagre 3.1.4, read-only, client-mounted, text list server-rendered and accessible, TB under 520 px). Deviation from additions 4.12: diagram edges use --ic-neutral, because --border-strong measures 1.63:1 on --bg-panel and fails the 3:1 graphic rule. Orchestrator reviewed panel-diagram-light: TB layout, state pills, 'hosts' labels, text list. served= from the implementer's report.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Chart, stat, diff and diagram blocks render in Ask and the assistant panel, each from stored tool results only: chart from a subject's backup sizes, stats as counts, a field diff of two reads of the same operation, and diagrams as structured graphs laid out by the page (never model-written text). Chart tokens are aliases with graphic contrast pairs; every block has a one-column layout at panel width.
<!-- SECTION:FINAL_SUMMARY:END -->
