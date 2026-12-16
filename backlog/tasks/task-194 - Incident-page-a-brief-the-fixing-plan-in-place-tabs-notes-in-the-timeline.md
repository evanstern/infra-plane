---
id: TASK-194
title: 'Incident page: a brief, the fixing plan in place, tabs, notes in the timeline'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-16T06:26:31Z'
updated_date: '2026-12-16T19:20:19Z'
labels:
  - declutter
dependencies:
  - TASK-177
ordinal: 172000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The incident page opens with a brief: the title and state, one sentence on where the incident stands, and what it touches, since when, and the reading that shows the problem now. A linked plan that waits for approval is shown as its block with its buttons; a plan that is not destructive is approved there, a destructive one only on its own page (Q3). The stacked sections become tabs, opening on What happened: What happened, Evidence, Plans, Postmortem (Q1). Notes are entries of What happened, in order with every other event, with the form to add one under the list; the separate Notes section goes (Q2). Members move behind a link on the Evidence tab. The Inbox, the Timeline and the assistant panel stay as built, with phase 2's changes (Q4). Decision: docs/decisions/task-158-declutter-incident.md. Mock-up: docs/design/declutter/phase-7/round-1/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The incident page shows the brief and the four tabs, opening on What happened
- [ ] #2 A note appears as a timeline entry in order, and the Notes section is gone
- [ ] #3 A linked plan that waits shows as its block; a non-destructive plan can be approved there
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 165 (specs/165-incident-page). Lane D. Build waits for TASK-177 (phase 2 plan block) to merge; then one sonnet-implementer dispatch. Phases: helpers; page (brief, tabs, notes in What happened, plan block); e2e, docs, screens.
<!-- SECTION:PLAN:END -->
