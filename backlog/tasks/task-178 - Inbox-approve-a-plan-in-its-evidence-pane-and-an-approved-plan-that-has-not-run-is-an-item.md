---
id: TASK-178
title: >-
  Inbox: approve a plan in its evidence pane, and an approved plan that has not
  run is an item
status: Done
assignee: []
created_date: '2026-12-16T05:38:17Z'
updated_date: '2026-12-16T21:58:21Z'
labels:
  - declutter
dependencies:
  - TASK-177
ordinal: 156000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
In the evidence pane of a plan item the plan block replaces the single Review and approve button; the list, the pane and Ask, Snooze and Dismiss stay. An approved plan that has not run is an item under Cannot wait until it runs, is withdrawn or lapses (Q2). Decision: docs/decisions/task-158-declutter-plans-elsewhere.md. Mock-up: docs/design/declutter/phase-2/round-1/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A plan item's evidence pane shows the plan block with its buttons
- [x] #2 An approved plan that has not run is listed under Cannot wait, and leaves when it runs, is withdrawn or lapses
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 149 (specs/149-inbox-plan-block). Stacked on TASK-177. Dispatch sonnet-implementer.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
served= is from the implementer's report (subagent transcript not readable on this host).
Implementer's calls: there is no 'withdrawn' plan status, so a rejection counts as withdrawing; decisions from the pane send no via (APPROVAL_VIA is chat|plan-page), and an 'inbox' value would be a separate change; only plan.pending and plan.approved-not-run get the block. Screenshots: /mnt/project-files/declutter-build/task-178/.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
In the Inbox, a plan item's evidence pane shows the plan block with its buttons (Approve and run, Approve only, Reject, Run now) and its progress in place; Ask, Snooze and Dismiss stay. A new derived kind, plan.approved-not-run, lists an approved plan that has not run under Cannot wait until it runs, is rejected or lapses (spec 149).
<!-- SECTION:FINAL_SUMMARY:END -->
