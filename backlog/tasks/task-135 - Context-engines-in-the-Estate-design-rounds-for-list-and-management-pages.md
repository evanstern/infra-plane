---
id: TASK-135
title: 'Context engines in the Estate: design rounds for list and management pages'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T10:11:59Z'
updated_date: '2026-12-12T10:44:46Z'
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
- [x] #1 Round 1 options for the Estate list and engine management pages are published for review
- [x] #2 Operator pick recorded as a decision record
- [x] #3 SPEC.md gains a Context engines section written against the pick
- [x] #4 Build cards exist on the board for the chosen design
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

Operator pick 2026-12-12 10:37Z (decision card): option A plus Try a search on Overview and the Documented-by drill-down. Operator approved the four mock-up calls 10:37Z: endpoint URL shown on engine Settings; Add engine uses a secret-reference picker, no token field; Remove switches off in the in-app layer; an unreachable engine raises an Inbox item and flags the tree.

Dispatch: tier=fable pinned=fable served=claude-fable-5-2

Outcome docs (1ef5a5c8): docs/decisions/task-135-context-engines.md, SPEC.md §7.4 Context engines (plus §4, 5.4, 5.5, 5.7, 6.2, 7.1-7.3, 11.6, 12, 14, 16, 17 Q12-Q17), docs/design/context-engines/CARDS.md. Cards created: CE-1 TASK-136, CE-2 TASK-137, CE-3 TASK-138, CE-4 TASK-139, CE-5 TASK-140 (ADR superseding ADR-0015), CE-6 TASK-141, CE-7 TASK-142, CE-8 TASK-143, CE-9 TASK-144. Open for the operator: SPEC §17 Q12-Q17 (Q15: engine config writes as plans vs ADR-0043 audited record operations). Brief/report say TASK-113 for in-app config; the board id is TASK-125 (ADR-0043).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Design round for context engines in the Estate. Operator picked option A (Estate tree group, /estate/engines list, engine entity pages) with B's Try a search and Documented-by drill-down, and approved the four mock-up calls. Decision record docs/decisions/task-135-context-engines.md, SPEC.md §7.4, build cards TASK-136..144 (first slice TASK-136..139 needs no port change).
<!-- SECTION:FINAL_SUMMARY:END -->
