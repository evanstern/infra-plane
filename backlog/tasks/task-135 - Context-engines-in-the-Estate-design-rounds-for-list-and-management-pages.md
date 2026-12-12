---
id: TASK-135
title: 'Context engines in the Estate: design rounds for list and management pages'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-12T10:11:59Z'
updated_date: '2026-12-12T10:29:34Z'
labels:
  - design
  - roadmap
dependencies: []
ordinal: 126000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Operator ask (Evan, 2026-12-12): show Context Engines (for example Akashic and Open Brain) as a list in the Estate, and run a design round on how they show up and what their management pages look like. Deliverable: pdlc design rounds (options under docs/design/context-engines/), a decision record, a spec section added to docs/design/product/SPEC.md, and build cards. Design rule: engines are adapters behind the context-source port (ADR-0015); show only what an engine's capabilities report, never assume Akashic's features.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Round 1 options for the Estate list and engine management pages are published for review
- [ ] #2 Operator pick recorded as a decision record
- [ ] #3 SPEC.md gains a Context engines section written against the pick
- [ ] #4 Build cards exist on the board for the chosen design
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
pdlc design rounds. Round 1 brief docs/design/context-engines/round-1/BRIEF.md: three options (A Estate group, B knowledge lens, C engine on its workload), Akashic rich page, Open Brain thin page, unreachable engine. Mock-ups dispatched to Fable, as for the product rounds (operator's standing ask, TASK-96). Then operator pick, decision record, SPEC.md section, build cards.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Operator checkpoint: mock-up work dispatched to model fable (claude-fable-5-2) on the operator's standing ask that Fable does design rounds (recorded on TASK-96, 2026-12-11).

Dispatch: tier=fable pinned=fable served=claude-fable-5-2

Round 1 built (a424ed5a): docs/design/context-engines/round-1/ (option-a/b/c.html, index.html, REPORT.md, shots/). Designer recommends A (Estate group) plus B's Try a search on Overview and Documented-by drill-down. Open calls for the operator: endpoint URL shown on engine Settings (spec 071 D8 hides it); Add engine picks a secret reference, no token field; Remove = switch off in the in-app layer; unreachable engine opens an inbox item and flags the tree.
<!-- SECTION:NOTES:END -->
