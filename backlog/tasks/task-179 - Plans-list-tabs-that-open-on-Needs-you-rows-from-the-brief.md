---
id: TASK-179
title: 'Plans list: tabs that open on Needs you, rows from the brief'
status: Done
assignee: []
created_date: '2026-12-16T05:38:21Z'
updated_date: '2026-12-16T18:57:38Z'
labels:
  - declutter
dependencies:
  - TASK-159
ordinal: 157000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The status filter of the plans list becomes tabs and the list opens on Needs you (Q4). The filter by VM stays. A row is the state, the brief's title and its first fact, who and when, in place of the action id and the VM number. Decision: docs/decisions/task-158-declutter-plans-elsewhere.md. Mock-up: docs/design/declutter/phase-2/round-1/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The list opens on Needs you, with the other states as tabs
- [x] #2 A row shows the brief's title and first fact, not the action id
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 144 (specs/144-plans-list-tabs). Stacked on TASK-159. Dispatch sonnet-implementer.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
served= is from the implementer's report (subagent transcript not readable on this host).
Implementer's call: GET /api/plans takes one status and returns no counts, so the page loads up to about 500 plans and counts and filters them in the browser, with a note when the cap is reached. Tab ids go in ?status= (needs, running, finished, notrun, all), and an old status value selects its tab. Screenshots: /mnt/project-files/declutter-build/task-179/.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The plans list is tabs (Needs you, Running, Finished, Not run, All, each with a count) and opens on Needs you, or on All when nothing waits. A row is the state, the brief's title, its first fact, who and when; the VM filter stays (spec 144).
<!-- SECTION:FINAL_SUMMARY:END -->
