---
id: TASK-83
title: Traces for in-house services
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T19:53:02Z'
labels:
  - placeholder
  - roadmap
  - parked
milestone: m-7
dependencies:
  - TASK-67
ordinal: 82000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Self-built services in the realm emit traces that infra-plane can show next to logs.

**Scope (from the design research feature map):**
- Traces (E10).

**Builds on:** the log store (TASK-67).

**New ports or adapters:** a trace-store adapter.

**Readiness:** speculative or a large investment.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Parked. When picked up: traces beside logs on an entity's Logs tab (docs/design/product/SPEC.md sections 7.2, 14.3). No design-system additions.
<!-- SECTION:NOTES:END -->
