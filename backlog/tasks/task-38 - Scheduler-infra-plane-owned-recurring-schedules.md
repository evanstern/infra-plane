---
id: TASK-38
title: 'Scheduler: infra-plane-owned recurring schedules'
status: To Do
assignee: []
created_date: '2026-12-11T02:41:00Z'
updated_date: '2026-12-11T19:52:53Z'
labels:
  - placeholder
  - roadmap
  - foundation
milestone: Agents and automation
dependencies: []
ordinal: 37000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Recurring work (drift checks, digests, drills, expiry checks) runs from schedules infra-plane owns, records and audits. Runtime cron is never used for it (ADR-0008).

**Scope (from the design research feature map):**
- Scheduled jobs and scheduled agents (AG5).

**Builds on:** ADR-0008 (scheduling belongs to infra-plane), the record store, the audit log.

**Open questions for the spec:**
- Job model: in-process timer or a durable queue in the record store.
- Whether this lands inside the first slice that needs it (ADR-0004) rather than alone.

**Readiness:** buildable on APIs that exist today.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives on the Agents page as the Schedules section; a schedule is a row, not a page (docs/design/product/SPEC.md sections 4, 10, 14.4). No new state family proposed; if schedules need states, propose them in this card's spec against docs/design/design-system/additions-proposal.md section 1.1.
<!-- SECTION:NOTES:END -->
