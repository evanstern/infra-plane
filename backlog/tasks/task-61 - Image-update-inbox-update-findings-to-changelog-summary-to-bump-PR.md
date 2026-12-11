---
id: TASK-61
title: 'Image update inbox: update findings to changelog summary to bump PR'
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T19:52:58Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-4
dependencies:
  - TASK-53
  - TASK-98
ordinal: 60000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Available image updates arrive in one inbox with a changelog summary, and the operator can open a bump pull request from it.

**Scope (from the design research feature map):**
- Image update inbox (D7).

**Builds on:** the forge adapter (TASK-53) and the LLM port for summaries.

**New ports or adapters:** an image-update source adapter (for example Diun, WUD or Renovate).

**Open questions for the spec:**
- If a realm already runs an update bot, read its PRs rather than open new ones.

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives in the Updates report and the Inbox. One item per decision: an update with a deploy plan is evidence of the plan's item; an update with no plan is its own item under When you can. There is one inbox, not a separate update inbox (docs/design/product/SPEC.md sections 6.2, 7.3). Carries the Update family; the state is 'held', not 'pinned' (docs/design/design-system/additions-proposal.md section 1.2). Dependency added: TASK-98, because update findings arrive as an item kind of the Inbox.
<!-- SECTION:NOTES:END -->
