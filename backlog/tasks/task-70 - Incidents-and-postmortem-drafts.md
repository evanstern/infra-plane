---
id: TASK-70
title: Incidents and postmortem drafts
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T09:24:14Z'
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

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 An operator declares an incident from an alert group or any Inbox item; a critical alert group open over 15 minutes suggests it; agents cannot create or change incidents
- [x] #2 The incident page shows evidence, events as a Timeline group, notes, linked plans and the resolution; open incidents are one Cannot wait Inbox item that carries their alerts
- [x] #3 On resolve a cited postmortem draft is created; the operator edits it and files it to the knowledge store, and the page shows its URN
- [x] #4 Every incident change is versioned and audited, with preview and inverse
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 066 (specs/066-incidents), ADR-0045: incident records (versioned, audited), operator-declared from alert groups or any Inbox item with a suggestion on critical groups open 15 min; auto-join by entity; incident.open Inbox item; incident page; Timeline kind and group; postmortem drafted by the assistant on resolve with citations, edited and filed to the knowledge store. Two phases to sonnet.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives as the inbox item kind 'open incident' under Cannot wait with its evidence view, as an incident group on the Timeline, and as the incident page; there is no incidents list page (docs/design/product/SPEC.md sections 6.2, 9.2). Carries the Incident family and the incident group (docs/design/design-system/additions-proposal.md sections 1.2, 4.7). Acknowledge is a record write.

Operator answer 2026-12-12 07:47Z (decision card): the operator declares incidents (from an alert group or any Inbox item); a critical alert group open over 15 minutes shows a Declare incident suggestion.

Operator answer 2026-12-12 07:47Z (decision card): a postmortem draft is a record in infra-plane; filing sends it to Akashic through the knowledge store port (TASK-53), so it becomes citable.

Operator answer 2026-12-12 07:47Z (decision card): when an incident is resolved the assistant drafts the postmortem from its timeline, evidence and notes, with citations; the operator edits and files it.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 1 (T001-T002, back end) judgment calls by the implementer: extra inverse ops incident_note_remove, incident_delete, postmortem_unfile; status-split Inbox actions; UUIDv7 ids; new knowledge record type postmortem; incident service always built, so list_incidents and get_incident appear in every MCP golden.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 2 (T003-T006, web, e2e, screens): check 280/280, e2e 190 passed. Judgment calls: Declare offered on every Inbox kind but incident.open; plans from an incident are reboot plans per vm: entity, back link by ?incident= query; page uses the timeline assist profile; member Remove only (no Add, D7 names none); demo suggests after 1 minute (IP_INCIDENT_SUGGEST_AFTER_MINUTES=1). Found: postmortem sources include incident.get read audits; to filter before the PR.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Fix pass: read-only audit entries left out of postmortem sources (effect class via injected operation registry; 50a98630).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Incidents (spec 066, ADR-0045): an operator declares an incident from an alert group or any Inbox item (agents cannot); a critical group open past IP_INCIDENT_SUGGEST_AFTER_MINUTES suggests it; alerts on the same entities join while open and their group items fold into one incident.open item under Cannot wait. The /incidents/:id page shows evidence, members, events as a Timeline group, notes, linked plans and the resolution. On resolve the assistant drafts a cited postmortem (template fallback), the operator edits it and files it through the KnowledgeStorePort (Akashic adapter; IP_INCIDENT_KNOWLEDGE_STORE) to urn:infra-plane:postmortem:<id>. Every change is an operator-only operation with preview and inverse, versioned and audited. Check 304/304, e2e 198/198 on real Postgres.
<!-- SECTION:FINAL_SUMMARY:END -->
