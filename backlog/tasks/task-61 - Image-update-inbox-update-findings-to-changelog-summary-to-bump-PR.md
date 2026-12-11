---
id: TASK-61
title: 'Image update inbox: update findings to changelog summary to bump PR'
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T02:43:00Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-4
dependencies:
  - TASK-53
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
