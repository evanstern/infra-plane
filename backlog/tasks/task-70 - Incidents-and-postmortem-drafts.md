---
id: TASK-70
title: Incidents and postmortem drafts
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T19:53:00Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-5
dependencies:
  - TASK-68
  - TASK-69
ordinal: 69000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Alerts group into incidents with evidence, notes and resolution, and a postmortem draft is filed as an artifact.

**Scope (from the design research feature map):**
- Incident objects (F2).
- Postmortem drafts (F3).

**Builds on:** alerts (TASK-68), the timeline (TASK-69), the incident-timeline record type (ADR-0011).

**Open questions for the spec:**
- Where postmortems live: a doc PR or a knowledge-engine record.

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives as the inbox item kind 'open incident' under Cannot wait with its evidence view, as an incident group on the Timeline, and as the incident page; there is no incidents list page (docs/design/product/SPEC.md sections 6.2, 9.2). Carries the Incident family and the incident group (docs/design/design-system/additions-proposal.md sections 1.2, 4.7). Acknowledge is a record write.
<!-- SECTION:NOTES:END -->
