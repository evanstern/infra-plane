---
id: TASK-51
title: 'Provenance-typed claims: documented, observed or inferred'
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T19:52:56Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-2
dependencies:
  - TASK-52
ordinal: 50000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Each answer sentence says whether a document says it, live state says it, or the model inferred it. Disagreements between sources are shown, not blended.

**Scope (from the design research feature map):**
- Provenance-typed claims (A2).

**Builds on:** the citation model (ADR-0010) and live-state-wins (ADR-0007).

**Open questions for the spec:**
- Whether this extends ADR-0010 or supersedes part of it.

**Readiness:** buildable on APIs that exist today.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives on each answer sentence in Ask and the assistant panel as a provenance mark: documented, observed or inferred (docs/design/product/SPEC.md section 14.5). Needs a state family or mark this design does not define; propose it in this card's spec (docs/design/design-system/additions-proposal.md section 5).
<!-- SECTION:NOTES:END -->
