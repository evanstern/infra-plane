---
id: TASK-55
title: 'More agent-runtime adapters: OpenClaw and Paperclip'
status: In Progress
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T10:08:34Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-3
dependencies:
  - TASK-54
ordinal: 54000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The same agent tasks run on other runtimes with no core change.

**Scope (from the design research feature map):**
- OpenClaw adapter (gateway client).
- Paperclip adapter (task to issue; completion from issue status).

**Builds on:** the agent-runtime port (TASK-54).

**New ports or adapters:** two runtime adapters.

**Open questions for the spec:**
- Which runtime the operator wants second.

**Readiness:** buildable on APIs that exist today.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): No new screen. Each runtime is a row in Settings under agent runtimes; runs look the same on any runtime (docs/design/product/SPEC.md sections 10, 14.4). No design-system additions.

Spec 079 (specs/079-more-agent-runtimes). Evan 2026-12-12 09:53Z: Paperclip first, then OpenClaw (both in this card per its scope). ADR-0072.
<!-- SECTION:NOTES:END -->
