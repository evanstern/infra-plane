---
id: TASK-88
title: >-
  Design the long-term product: information architecture, key screens and
  design-system additions
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T03:30:29Z'
updated_date: '2026-12-11T03:32:04Z'
labels:
  - design
  - roadmap
dependencies: []
priority: medium
ordinal: 87000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Operator asked (2026-12-11) for design rounds over the existing and placeholder roadmap cards (TASK-37..87): propose a long-term product design spec with mock-ups and any design-system changes, then update the backlog cards to match. Design rounds first (the product's information architecture is the operator's pick), then a decision record, the product design spec, design-system additions, and card updates.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Round 1 brief and three IA options with mock-ups, same fixture, both themes, wide and narrow
- [ ] #2 Operator picks an option; decision record in docs/decisions/task-88-product-ia.md
- [ ] #3 Product design spec written against the pick: object model, navigation, screen inventory mapped to cards
- [ ] #4 Design-system additions proposed: new state families, tokens and components, each checked against Signal's reserved-hue and rung rules
- [ ] #5 Roadmap cards updated: each names its screens and design-system needs; new cards added for shared UI foundations
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Design round 1 opened 2026-12-11 on the operator's word. Brief: docs/design/product/round-1/BRIEF.md. The question is the product's spine: A Console (sidebar of sections), B Inbox (attention inbox home), C Estate (entity-first with a command bar). Seven screens per option, one fixture; proposed design-system additions are the same on all three pages.
Operator checkpoint 2026-12-11 (recorded before the work): the operator asked for Fable to do the rounds ('I'd like to use fable for the rounds, please'). Round mock-ups are dispatched with the dispatch-call model parameter set to fable (claude-fable-5-2); there is no fable tier in .claude/model-tiers.json, so the pin is per-call.
<!-- SECTION:NOTES:END -->
