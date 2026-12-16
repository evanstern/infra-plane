---
id: TASK-160
title: 'Plan page: brief, buttons and tabs, with steps one line each'
status: In Progress
assignee: []
created_date: '2026-12-16T05:06:31Z'
updated_date: '2026-12-16T16:54:03Z'
labels:
  - declutter
dependencies:
  - TASK-159
ordinal: 148000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Rebuild the plan page and PlanCard to the round 2 mock-up: brief, buttons, then tabs (Steps, Checks, Exactly what will run, What it touches, History). Steps are one line in words with state and time; parameters, raw JSON and output open on click. JSON is formatted with two-space indents and braces on their own lines, in every JSON view. The raw change is a tab on a plan that is not destructive and stays open in view on a destructive one; amend SPEC.md 8.1 (P3, Q1). Decision: docs/decisions/task-158-declutter-plan-runbook.md. Mock-up: docs/design/declutter/round-2/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The plan page matches the round 2 mock-up in light and dark, at 1440 and 390
- [ ] #2 A destructive plan still shows its band, loss list, guard and raw change open; SPEC.md 8.1 is amended
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 143 (specs/143-plan-page-tabs). Stacked on TASK-159's branch until it merges. Dispatch sonnet-implementer.
<!-- SECTION:PLAN:END -->
