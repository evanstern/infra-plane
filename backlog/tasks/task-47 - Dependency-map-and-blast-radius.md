---
id: TASK-47
title: Dependency map and blast radius
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T19:52:55Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-1
dependencies:
  - TASK-45
ordinal: 46000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The operator can ask what breaks if a host, share or network goes away, and every write plan shows its blast radius.

**Scope (from the design research feature map):**
- Dependency map: shared storage, shared network namespaces, service dependencies (B3).
- Network topology diagram generated from inventory (B4).
- Blast radius shown on plans (feeds ADR-0009 plan format).

**Builds on:** inventory (TASK-45) and the plan format.

**Open questions for the spec:**
- Which dependencies are discovered and which are declared.

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives on the Dependencies tab, as the blast radius list on the plan page and plan block, and as the Estate map view (docs/design/product/SPEC.md sections 7.2, 8.1, 14.3). Carries the blast radius list (docs/design/design-system/additions-proposal.md section 4.6); the diagram block is TASK-95's.
<!-- SECTION:NOTES:END -->
