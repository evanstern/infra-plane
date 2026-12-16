---
id: TASK-158
title: 'Design rounds: declutter the app, plan and runbook pages first'
status: Done
assignee: []
created_date: '2026-12-16T04:41:09Z'
updated_date: '2026-12-16T06:26:59Z'
labels:
  - design
dependencies: []
ordinal: 146000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Operator (2026-12-16, live testing): pages are too busy. Rule: hide as much as possible, show only what must be shown, the rest one click away. Plans minimized by default with a short summary first, steps collapsed, details on click. A runbook flow (command, approve, apply, output) stays on one page. Run as pdlc design rounds, in phases: phase 1 plan pages and runbook pages; then a full-app run-through. The operator picks from mock-ups before anything is built. Ends with a decision record and specs written against the choice.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Phase 1 round 1 brief and comparable mock-up options for the plan page and the runbook flow are in docs/design/declutter/round-1/
- [x] #2 The operator has picked for phase 1 and docs/decisions/ holds the decision record
- [x] #3 The full-app run-through is phased, each phase with mock-ups and an operator pick
- [x] #4 Build work from each pick is carded as sweepable tasks; this card builds nothing
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Operator checkpoint (2026-12-16 04:39Z, live-test thread): the operator asked that the design thinking for this pass run on Fable 5.2 in its own thread. The rounds (briefs, mock-ups, reports) are design work done inline by that session on his word; nothing here is implementation of a spec. Builds from each pick are carded and dispatched at tier.

Round 1 (2026-12-16): docs/design/declutter/round-1/ holds BRIEF.md, three options (A Drawers, B Focus, C Rail), each drawing the same drill plan and runbook in four states, and index.html with proposals P1 to P8 and questions Q1 to Q5. Recommendation: A for both pages. Phases of the full-app run-through: docs/design/declutter/PHASES.md. The pdlc plugin is not installed in the cloud session, so the design-rounds convention was followed by hand. Live-test findings outside phase 1 are listed per phase in PHASES.md. Awaiting the operator's pick.

Round 1 answer (operator, 2026-12-16 05:00Z): A Drawers is the base, but the stacked closed sections read as more steps, not as sections with different purposes; he suggested tabs. Round 2 (docs/design/declutter/round-2/): A with the sections as tabs (Steps selected; only steps open in place), plan and runbook pages. Q1 to Q4 of round 1 still open.

Round 2 answer (operator, 2026-12-16 05:03Z): 'I like it.' One change: every JSON view is pretty-printed, two-space indents, braces on their own lines. Drawn in the mock-up; recorded in round-2/BRIEF.md.

Phase 1 decided (operator, 2026-12-16 05:05Z decision card and 05:06Z message): A with tabs, proposals P1 to P8 accepted, Q1 to Q4 as recommended. Record: docs/decisions/task-158-declutter-plan-runbook.md. Build carded as TASK-159 to TASK-166. Next: phase 2 round (plans outside the plan page).

Phase 2 round 1 (2026-12-16): docs/design/declutter/phase-2/round-1/ draws the plan block in chat, the Inbox item, the plans list and the Timeline row, one design with Q1 drawn both ways. Questions Q1 to Q4 in its BRIEF.md. Awaiting the operator. PR 149 is open for phase 1 and held unmerged on his word until the live test ends.

2026-12-16 05:36Z phase 2 DECIDED by the operator (decision card): the design as drawn, Q1..Q4 as recommended. Record: docs/decisions/task-158-declutter-plans-elsewhere.md. Build cards TASK-177..180. Rule for later phases: draw the whole page, mark the change. Next: phase 3, the Automation pages.

2026-12-16 phase 3 round 1 drawn (Automation page and run page, each as proposed and as built): docs/design/declutter/phase-3/round-1/. Questions Q1..Q4 in its BRIEF.md. Awaiting the operator.

2026-12-16 05:44Z phase 3 DECIDED by the operator (decision card): the design as drawn, Q1..Q4 as recommended. Record: docs/decisions/task-158-declutter-automation.md. Build cards TASK-181..184. Next: phase 4, the Estate entity pages.

2026-12-16 phase 4 round 1 drawn (the VM page: Overview and Backups, each as proposed and as built): docs/design/declutter/phase-4/round-1/. Questions Q1..Q4 in its BRIEF.md. Node, stack, service and share pages follow in round 2 of the phase. Awaiting the operator.

2026-12-16 05:49Z phase 4 round 1 DECIDED by the operator (decision card): the VM page as drawn, Q1..Q4 as recommended. Record: docs/decisions/task-158-declutter-estate-pages.md. Build cards TASK-185..188. Next: round 2 of phase 4, the node, stack, service and share pages.

2026-12-16 phase 4 round 2 drawn (the stack page, as proposed and as built): docs/design/declutter/phase-4/round-2/. Questions Q1..Q3 in its BRIEF.md; Q3 asks whether node, service and share keep their Overview. Awaiting the operator.

2026-12-16 06:07Z phase 4 round 2 DECIDED by the operator (decision card): the stack page as drawn, Q1..Q3 as recommended; node, service and share keep their Overview. Recorded in docs/decisions/task-158-declutter-estate-pages.md. Build card TASK-189. Next: phase 5, Reports and the coverage matrix.

2026-12-16 phase 5 round 1 drawn (the Backups report, as proposed and as built): docs/design/declutter/phase-5/round-1/. Questions Q1..Q3 in its BRIEF.md. Awaiting the operator.

2026-12-16 06:18Z phase 5 DECIDED by the operator (decision card): the report design as drawn, Q1..Q3 as recommended. Record: docs/decisions/task-158-declutter-reports.md. Build cards TASK-190, TASK-191. Next: phase 6, Settings and admin.

2026-12-16 phase 6 round 1 drawn (the Settings page, as proposed and as built): docs/design/declutter/phase-6/round-1/. Questions Q1..Q4 in its BRIEF.md. Awaiting the operator.

2026-12-16 06:21Z phase 6 DECIDED by the operator (decision card): Settings as drawn, Q1..Q4 as recommended. Record: docs/decisions/task-158-declutter-settings.md. Build cards TASK-192, TASK-193. Next: phase 7, the Inbox, Timeline, incidents and assistant panel.

2026-12-16 phase 7 round 1 drawn (the incident page, as proposed and as built): docs/design/declutter/phase-7/round-1/. Questions Q1..Q4 in its BRIEF.md; Q4 asks whether the Inbox, Timeline and assistant panel stay as built. Awaiting the operator.

2026-12-16 06:26Z phase 7 DECIDED by the operator (decision card): the incident page as drawn, Q1..Q4 as recommended; the Inbox, Timeline and assistant panel stay as built. Record: docs/decisions/task-158-declutter-incident.md. Build card TASK-194. The run-through is complete: outcome table in docs/design/declutter/PHASES.md.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Seven phases of design rounds, each picked by the operator on 2026-12-16 from mock-ups under docs/design/declutter/. Seven decision records in docs/decisions/task-158-declutter-*.md. Build carded as TASK-159..166 and TASK-177..194. Nothing was built on this card. Three decisions need an ADR before their build (TASK-162, TASK-165).
<!-- SECTION:FINAL_SUMMARY:END -->
