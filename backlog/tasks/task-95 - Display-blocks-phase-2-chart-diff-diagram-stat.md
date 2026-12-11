---
id: TASK-95
title: 'Display blocks, phase 2: chart, diff, diagram, stat'
status: To Do
assignee: []
created_date: '2026-12-11T17:43:26Z'
labels:
  - roadmap
  - assistant
milestone: m-3
dependencies:
  - TASK-92
references:
  - docs/design/assistant/capabilities.md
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
