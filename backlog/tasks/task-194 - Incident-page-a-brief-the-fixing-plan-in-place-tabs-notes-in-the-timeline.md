---
id: TASK-194
title: 'Incident page: a brief, the fixing plan in place, tabs, notes in the timeline'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T06:26:31Z'
updated_date: '2026-12-17T03:13:09Z'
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
- [x] #1 The incident page shows the brief and the four tabs, opening on What happened
- [x] #2 A note appears as a timeline entry in order, and the Notes section is gone
- [x] #3 A linked plan that waits shows as its block; a non-destructive plan can be approved there
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 165 (specs/165-incident-page). Lane D. Build waits for TASK-177 (phase 2 plan block) to merge; then one sonnet-implementer dispatch. Phases: helpers; page (brief, tabs, notes in What happened, plan block); e2e, docs, screens.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(served= from the implementer's report; the subagent transcript is not readable on this host.)
T001-T007 built; gate 387/388 (store-postgres needs Docker). T008 screens skipped: the app needs the compose OIDC stack. Notes render as incident timeline rows ('Note: …'; no note kind in the contracts); no note Remove (none existed). A plan leaves the block once applied and shows on Plans.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The incident page opens with a brief (title, state, a sentence on where it stands, Touches/Since/Now, the state's buttons), shows a waiting linked plan as the phase 2 plan block (approve and run for non-destructive, none for destructive), and puts its sections in four tabs opening on What happened. Notes are entries of What happened with the form under the list; Members sit behind a link on Evidence. Spec 165.
<!-- SECTION:FINAL_SUMMARY:END -->
