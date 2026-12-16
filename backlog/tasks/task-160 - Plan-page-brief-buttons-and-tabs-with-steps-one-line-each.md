---
id: TASK-160
title: 'Plan page: brief, buttons and tabs, with steps one line each'
status: Done
assignee: []
created_date: '2026-12-16T05:06:31Z'
updated_date: '2026-12-16T19:23:09Z'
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
- [x] #1 The plan page matches the round 2 mock-up in light and dark, at 1440 and 390
- [x] #2 A destructive plan still shows its band, loss list, guard and raw change open; SPEC.md 8.1 is amended
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 143 (specs/143-plan-page-tabs). Stacked on TASK-159's branch until it merges. Dispatch sonnet-implementer.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
served= is from the implementer's report (subagent transcript not readable on this host).
Calls made by the implementer: on a destructive plan the raw change comes before the approve guard, and there is no 'Exactly what will run' tab; warnings to accept stay in Checks, with a note above Approve that switches to that tab; SectionTabs is built by hand (packages/ui has no shadcn Tabs) and lane B uses the same API; step labels are mapped in packages/ui/src/lib/step-labels.ts. Screenshots: /mnt/project-files/declutter-build/task-160/.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(e2e plan-page walks open the right tab; 8 specs run locally against the demo stack and passing)
Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5
(After merging main, plan-card uses lane B's SectionTabs. Tabs show a count only where something needs the operator: warnings to accept on Checks. Orchestrator's call, from the PHASES.md rule that a mark shows only where something needs attention.)
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The plan page is the brief, the buttons of the state, then tabs (Steps, Checks, Exactly what will run, What it touches, History), chosen by the URL hash. Steps are one line each and open in place. A destructive plan keeps its band, loss list, guard and raw change in view. Every JSON view uses formatJson (two-space indent). SPEC.md 8.1 amended (spec 143).
<!-- SECTION:FINAL_SUMMARY:END -->
