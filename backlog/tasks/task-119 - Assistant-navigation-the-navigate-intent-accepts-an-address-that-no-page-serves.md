---
id: TASK-119
title: >-
  Assistant navigation: the navigate intent accepts an address that no page
  serves
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T04:59:00Z'
updated_date: '2026-12-12T22:17:59Z'
labels:
  - bug
  - assistant
  - web
dependencies: []
priority: medium
ordinal: 115000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found 2026-12-12 in live test 5 in production. The operator typed Jump to vm-<id> in the command bar. No Go to result matched, so the text went to the assistant. The assistant called the navigate intent with an address it composed itself, with the path segment vm where the app uses vms. The intent succeeded and the browser showed a 404 page. The navigate operation (packages/core/src/app/operations/ui.ts) takes any app path and nothing checks it against the route table. Two defects: an address that no page serves is accepted, and a plain jump request by VM id finds no Go to result in the command bar.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A navigate intent whose address no page serves is refused, and the answer says that the page was not found
- [x] #2 The assistant reaches an entity page by entity key, not by a path that it composes
- [x] #3 A command bar query that names a VM by id, with or without a verb such as jump to, lists that VM under Go to
- [x] #4 A test reproduces the live case: a navigate intent with a misspelled entity path
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 095: APP_PAGE_PATTERNS in contracts kept in sync with routes.ts by a web test; navigate refuses unknown paths (page not found) and accepts entity {kind,key,tab}; command bar matches 'jump to vm-<id>' style queries under Go to. One sonnet dispatch.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Spec 095. contracts app-pages.ts: APP_PAGE_PATTERNS, matchAppPage, entityPagePath (kept in sync with routes.ts by a web test). Navigate takes exactly one of to or entity {kind,key,tab}; unknown paths are refused as 'page not found' and nothing reaches the browser. Command bar lists a VM under Go to for 'jump to vm-<id>' style queries. Tests reproduce the /estate/vm/<id> case; e2e command-bar case added.
<!-- SECTION:FINAL_SUMMARY:END -->
