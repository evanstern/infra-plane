---
id: TASK-69
title: Unified change timeline
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T20:28:25Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-5
dependencies: []
ordinal: 68000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** One timeline answers 'what changed before it broke?': commits, merges, deploys, hypervisor tasks, container restarts, alerts, backup runs and board changes.

**Scope (from the design research feature map):**
- Unified timeline (F1).

**Builds on:** the audit log and record store (time-range queries, ADR-0011) and existing sources.

**Open questions for the spec:**
- Which event sources ship first; each later slice adds its own.

**Readiness:** buildable on APIs that exist today.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives at /timeline, and as the Changes tab of every entity (the same list, filtered). Rows the assistant caused carry the operator's tag with 'via assistant' (docs/design/product/SPEC.md sections 9.1, 11.15). Carries the timeline row (docs/design/design-system/additions-proposal.md section 4.7); the timeline display block (phase 3) is designed here.
<!-- SECTION:NOTES:END -->
