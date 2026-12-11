---
id: TASK-44
title: Secret inventory and rotation tracking (names only, never values)
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T19:52:54Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-0
dependencies:
  - TASK-45
ordinal: 43000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The operator sees which secrets each stack references, their age and last rotation, and the rotation runbook. No secret value ever reaches the UI or the LLM.

**Scope (from the design research feature map):**
- Secret inventory and rotation tracking (H11).
- Secret-reference coverage per stack (D6).

**Builds on:** the container inventory (TASK-45); ADR-0002 (no site data in the repo).

**New ports or adapters:** a secrets-manager adapter that reads metadata only.

**Open questions for the spec:**
- Which secrets managers to support first.
- Relation to the secrets broker (TASK-72).

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives on the Secrets tab of stack and service pages, on the Secrets page in the user menu, and as an inbox item kind 'rotation overdue' under When you can. Names, age and rotation only, never a value (docs/design/product/SPEC.md sections 6.2, 7.2, 12). Needs a state family this design does not define; propose it in this card's spec (docs/design/design-system/additions-proposal.md section 5).
<!-- SECTION:NOTES:END -->
