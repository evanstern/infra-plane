---
id: TASK-84
title: Household status page and household view
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-13T07:06:50Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-5
dependencies:
  - TASK-66
  - TASK-71
ordinal: 83000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** People who are not operators can see whether the services they use are up, and why something is slow.

**Scope (from the design research feature map):**
- Private status page (F5).
- Household-facing view (K4).

**Builds on:** the health view (TASK-66) and roles from the policy engine (TASK-71).

**Open questions for the spec:**
- How household members sign in.

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives at its own address in a minimal shell with no top bar: the services a person uses, up or not, in plain words. It is not part of the operator's shell (docs/design/product/SPEC.md sections 2, 12; open question Q8). Uses the Check family.
<!-- SECTION:NOTES:END -->
