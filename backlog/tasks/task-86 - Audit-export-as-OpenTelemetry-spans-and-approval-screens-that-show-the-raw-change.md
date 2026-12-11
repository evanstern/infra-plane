---
id: TASK-86
title: >-
  Audit export as OpenTelemetry spans, and approval screens that show the raw
  change
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T19:53:03Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-6
dependencies: []
ordinal: 85000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The audit log can be exported as OpenTelemetry GenAI spans, and every approval screen shows the raw diff and command, not only an agent's summary.

**Scope (from the design research feature map):**
- Audit of every action as OTel spans next to the append-only table (I3).
- Approval-manipulation guard (I7).

**Builds on:** the hash-chained audit log and the plan pages from slice 1.

**Open questions for the spec:**
- Check what plan pages show today before scoping I7.

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives on the plan page (the raw change always in view) and on the Audit page (export). The plan block in chat depends on the raw change section: a non-destructive plan is approvable in chat only once that section has been opened, a destructive plan only on the plan page (operator, decision 6) (docs/design/product/SPEC.md sections 8.1, 8.2). Uses the Diff view from TASK-101.
<!-- SECTION:NOTES:END -->
