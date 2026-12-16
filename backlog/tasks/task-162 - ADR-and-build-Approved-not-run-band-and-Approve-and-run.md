---
id: TASK-162
title: 'ADR and build: Approved-not-run band and Approve and run'
status: In Progress
assignee: []
created_date: '2026-12-16T05:06:38Z'
updated_date: '2026-12-16T18:58:09Z'
labels:
  - declutter
dependencies:
  - TASK-160
ordinal: 150000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Write the ADR for offering approve and apply as one press on a plan that is not destructive: two gate steps and two audit entries remain, Approve only stays, a destructive plan keeps two separate steps. Then build the button and the 'Approved. Nothing has run yet.' band with Run now, on the plan page and wherever a plan block shows (P6, Q3). Decision: docs/decisions/task-158-declutter-plan-runbook.md. Mock-up: docs/design/declutter/round-2/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 An accepted ADR records the rule
- [ ] #2 An approved plan that has not run says so, with one button to run it
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 146 (specs/146-approve-and-run). ADR-0130 Accepted at sign-off (2026-12-16 15:42Z). Stacked on TASK-160. Dispatch sonnet-implementer.
<!-- SECTION:PLAN:END -->
