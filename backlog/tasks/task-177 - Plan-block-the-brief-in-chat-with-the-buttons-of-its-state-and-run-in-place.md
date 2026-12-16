---
id: TASK-177
title: 'Plan block: the brief in chat, with the buttons of its state and run in place'
status: In Progress
assignee: []
created_date: '2026-12-16T05:37:48Z'
updated_date: '2026-12-16T19:23:42Z'
labels:
  - declutter
dependencies:
  - TASK-159
  - TASK-162
ordinal: 155000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Replace the chat plan block (packages/ui plan-block) with the phase 2 block: the brief's title, state, one sentence and first three facts, the rest one click away, the buttons of the state, and a foot linking to the plan page's tabs. States: waiting, approved and not run, running, finished, rejected. After Approve only, a plan that is not destructive can be run from the block (Q1); a destructive plan's block has no approve or run control. Amend SPEC.md §8.2, which says apply stays on the plan page. Decision: docs/decisions/task-158-declutter-plans-elsewhere.md. Mock-up: docs/design/declutter/phase-2/round-1/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The block shows the brief and the buttons of each state, as the mock-up's sheet has them
- [ ] #2 A non-destructive approved plan can be run from the block, and its progress and result show there
- [ ] #3 A destructive plan's block offers no approve or run control
- [ ] #4 SPEC.md §8.2 is amended
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 147 (specs/147-plan-block). Stacked on TASK-162. Dispatch sonnet-implementer.
<!-- SECTION:PLAN:END -->
