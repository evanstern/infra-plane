---
id: TASK-92
title: 'Display blocks, phase 1: table, entity, log, plan, steps'
status: To Do
assignee: []
created_date: '2026-12-11T17:43:24Z'
updated_date: '2026-12-11T19:53:04Z'
labels:
  - roadmap
  - assistant
milestone: m-3
dependencies:
  - TASK-91
references:
  - docs/design/assistant/capabilities.md
ordinal: 91000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Tool results render in chat as typed displays, with data taken from the result by reference.

**Scope.** Display schemas in packages/contracts; one data-display stream part; a display registry and components in packages/ui; text fallbacks for MCP and unknown kinds; the show tool; Tool, Task and Chain of Thought patterns copied from AI Elements.

**Proposal.** Scope comes from docs/design/assistant/capabilities.md (2026-12-11). Write the spec with Spec Kit when its turn comes. Dependencies are proposed, not operator decisions.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The five display kinds render from tool results in the Ask page
- [ ] #2 A display payload cannot carry values that are not in the referenced tool result
- [ ] #3 An unknown display kind renders its text fallback
- [ ] #4 New components pass the token and contrast checks
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Shows as the table, entity, log and steps blocks, each with a caption, citation, cap line and 'Open full size', in one column (docs/design/product/SPEC.md section 11.11). Carries the block frame and the tool row (docs/design/design-system/additions-proposal.md sections 4.10, 4.12).
<!-- SECTION:NOTES:END -->
