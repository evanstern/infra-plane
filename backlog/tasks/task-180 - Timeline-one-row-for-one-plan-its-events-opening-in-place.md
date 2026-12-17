---
id: TASK-180
title: 'Timeline: one row for one plan, its events opening in place'
status: Done
assignee: []
created_date: '2026-12-16T05:38:25Z'
updated_date: '2026-12-16T18:57:39Z'
labels:
  - declutter
dependencies:
  - TASK-159
ordinal: 158000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A plan's proposed, approved and applied events show as one Timeline row that says where the plan ended; its events open in place (Q3). Every event is still recorded and still in the audit trail. Filters and every other row stay. Decision: docs/decisions/task-158-declutter-plans-elsewhere.md. Mock-up: docs/design/declutter/phase-2/round-1/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A plan has one Timeline row, with its events one click away
- [x] #2 The audit trail still holds every event
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 145 (specs/145-timeline-plan-row). Stacked on TASK-159. Dispatch sonnet-implementer.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
served= is from the implementer's report (subagent transcript not readable on this host).
Implementer's call: grouping is opt-in with group=plan in the core timeline service. /timeline sends it; the entity Changes tabs and MCP list_timeline still return every event. The row sits at the plan's newest matching event and holds all its events. Screenshots: /mnt/project-files/declutter-build/task-180/.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
On /timeline a plan is one row that says where it ended (brief title plus end state) and opens in place to its events, with a link to the plan page. Grouping happens in the core timeline service, so a plan counts once across pages. The audit trail is unchanged (spec 145).
<!-- SECTION:FINAL_SUMMARY:END -->
