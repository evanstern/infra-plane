---
id: TASK-80
title: Knowledge graph view
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-13T05:51:34Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-2
dependencies:
  - TASK-47
ordinal: 79000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Entities, their dependencies and the documents about them are browsable as a graph.

**Scope (from the design research feature map):**
- Knowledge graph view (A12).

**Builds on:** the dependency map (TASK-47) and the context sources.

**Open questions for the spec:**
- Whether a context engine's own graph is reused rather than rebuilt.

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives in the Estate map view: the dependency map of TASK-47 with documents added (docs/design/product/SPEC.md section 14.3). Uses the structured-graph rendering of the diagram block (TASK-95); no model-written diagrams.
<!-- SECTION:NOTES:END -->
