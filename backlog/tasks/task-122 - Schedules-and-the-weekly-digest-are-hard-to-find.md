---
id: TASK-122
title: Schedules and the weekly digest are hard to find
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T04:59:00Z'
updated_date: '2026-12-12T21:00:06Z'
labels:
  - web
dependencies: []
priority: medium
ordinal: 118000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Operator feedback 2026-12-12, live test 5. The operator could not find where to create a schedule or where to open the weekly digest. Both sit on the Agents page, under the headings Schedules and Reports. Nothing in the main navigation names them. The operator asked the assistant how do I create a schedule, and the assistant gave no answer.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The command bar lists Schedules and the weekly digest under Go to when the operator types schedule or digest
- [x] #2 The main navigation, or a page it names, makes clear where schedules and reports are
- [x] #3 A browser test opens the schedule form and the latest digest from the command bar
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/100-find-schedules-digest: command-bar Go to entries (Schedules, New schedule, Weekly digest, Reports) with keywords; Agents page section nav and description; deep links; e2e.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=sonnet served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Command bar Go to lists Schedules, New schedule, Weekly digest (opens newest report, falls back to /agents#reports) and Reports, matched by keywords. Agents page gains a subtitle, a section nav (Runs, Schedules, Reports) with anchors, and deep links (#section, ?new=schedule) that scroll and focus the heading; top-bar Agents item carries the description. e2e covers schedule form and latest digest from the command bar; pnpm check 332/332; screens in specs/100-find-schedules-digest/screens.
<!-- SECTION:FINAL_SUMMARY:END -->
