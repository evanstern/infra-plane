---
id: TASK-121
title: 'Timeline: text search, and rows that name what changed'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T04:59:00Z'
updated_date: '2026-12-12T20:50:18Z'
labels:
  - web
dependencies: []
priority: medium
ordinal: 117000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Operator feedback 2026-12-12, live test 5. The task was to find one named snapshot on the Timeline. The rows read Proposed snapshot of vm:<id>, Approved plan for <name> and Applied change on <name>: ok. No row shows the snapshot name, and an applied change does not say which action ran. The operator opened each row and searched the page text by hand. The Timeline filters by time window, entity, actor and kind, and has no text search. A request to the assistant on the Timeline view for the snapshot by name ended with no answer, because list_timeline refused the snapshot name as an entity. The rows also show the actor as a subject id, not as a display name.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A Timeline row for a plan or an applied change names the action and its main parameter, such as the snapshot name
- [x] #2 The Timeline has a text search that matches the summary, the entity and the parameters of an event
- [x] #3 The assistant on the Timeline view finds an event by a name inside its parameters
- [x] #4 A row shows the display name of the actor when one is known
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/099-timeline-search: action+parameter summaries, params on events, q search with scan cap, list_timeline q, actor display names, web search field.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=sonnet served=claude-sonnet-5-5

Plan rows read the plan record for action+param (works for old entries); q search with 2,000 scan cap; actor name from OIDC name/preferred_username on new entries; agent label from key name at serve time. Check 332/332, timeline e2e 3/3.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Timeline rows for plans name the action and its main parameter (e.g. Proposed snapshot "pre-upgrade" of demo-web), events carry redacted params, and a q text search (API, list_timeline, a search field with Search further) matches summary, entity and params with a 2,000-event scan cap. list_timeline's entity refusal points to q. Rows show the operator's name (new entries, from identity claims) and the agent key's name.
<!-- SECTION:FINAL_SUMMARY:END -->
