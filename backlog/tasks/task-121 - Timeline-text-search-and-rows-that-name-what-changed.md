---
id: TASK-121
title: 'Timeline: text search, and rows that name what changed'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-12T04:59:00Z'
updated_date: '2026-12-12T20:33:10Z'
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
- [ ] #1 A Timeline row for a plan or an applied change names the action and its main parameter, such as the snapshot name
- [ ] #2 The Timeline has a text search that matches the summary, the entity and the parameters of an event
- [ ] #3 The assistant on the Timeline view finds an event by a name inside its parameters
- [ ] #4 A row shows the display name of the actor when one is known
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/099-timeline-search: action+parameter summaries, params on events, q search with scan cap, list_timeline q, actor display names, web search field.
<!-- SECTION:PLAN:END -->
