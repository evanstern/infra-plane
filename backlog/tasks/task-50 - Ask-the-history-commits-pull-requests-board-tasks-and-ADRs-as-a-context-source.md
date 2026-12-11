---
id: TASK-50
title: >-
  Ask the history: commits, pull requests, board tasks and ADRs as a context
  source
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T19:52:56Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-2
dependencies: []
ordinal: 49000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** 'Why is this configured like that?' answers cite the ADR, the pull request, the board task and the commit trail.

**Scope (from the design research feature map):**
- Ask-the-history (A8).

**Builds on:** the context-source port and cited Q&A.

**New ports or adapters:** a git-forge source (commits, PRs, issues) and a board source.

**Open questions for the spec:**
- Which forges first.
- Overlap with what Akashic already indexes.

**Readiness:** buildable on APIs that exist today.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): No new screen. Citations into commits, pull requests, tasks and ADRs appear in Ask, in the assistant panel and from an entity's Changes tab (docs/design/product/SPEC.md section 14.5). No design-system additions.
<!-- SECTION:NOTES:END -->
