---
id: TASK-76
title: Local-model mode
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T19:53:01Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-6
dependencies: []
ordinal: 75000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** A privacy-sensitive deployment runs with local models only.

**Scope (from the design research feature map):**
- Offline and local-model mode (J6).
- Per-feature model choice (J5).

**Builds on:** the LLM provider port (ADR-0006).

**Open questions for the spec:**
- Minimum model quality for the level-3 judge.

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives in Settings under models, and as two assistant panel states: model unavailable, and a model without tool calling (docs/design/product/SPEC.md sections 11.14, 14.5). No design-system additions.
<!-- SECTION:NOTES:END -->
