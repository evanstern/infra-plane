---
id: TASK-139
title: 'Engine health: reachability, the unreachable inbox item, and the Changes tab'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-12T10:44:32Z'
updated_date: '2026-12-12T12:40:51Z'
labels:
  - roadmap
  - context-engines
milestone: m-2
dependencies:
  - TASK-136
ordinal: 130000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** An engine that stops answering is never silent. Its state turns unreachable from the outcomes of the searches infra-plane already makes, one Inbox item opens, the tree row takes the flag, and the engine page opens with a banner that says since when and why, with "Test the connection". The Health tab shows 24 hours of reachability and the last search, fetch and version calls. The Changes tab shows the timeline filtered to the engine, including the moment it became unreachable. No port change.

**Depends on.** CE-1, TASK-98 (Inbox item registry; done), TASK-69 (timeline; done), TASK-66 (health view and Check family; done).

From TASK-135 (design round, decision record docs/decisions/task-135-context-engines.md, SPEC.md §7.4). Card CE-4 in docs/design/context-engines/CARDS.md. Write the Spec Kit spec when its turn comes.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 After the limit set in the spec (SPEC §17 Q14), an engine whose searches fail is shown unreachable in the list, the tree and its page, and exactly one inbox item of the new kind exists for it; the item closes itself when a search answers.
- [x] #2 The banner and the item's evidence name the first failure, the count of failures in a row and the error, with no endpoint credentials in either.
- [x] #3 The Health tab's strip and rows are built only from recorded search, fetch and version calls, and have a text equivalent.
- [ ] #4 While an engine is unreachable its capabilities show as unknown with the last known value, and Retrieval and Settings still render.
- [ ] #5 Engine state changes and engine plans appear on the Changes tab and on the Timeline.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 085 (specs/085-engine-health). Q14 answered: 3 failures in a row; slow at half the deadline; This week; limits are settings. Built on task-138-wip; implementation dispatched to sonnet-implementer.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented on task-139-wip: specs/085-engine-health (D1-D7). Core streak/strip/transitions, engine.unreachable Inbox kind, timeline source, config IP_ENGINE_UNREACHABLE_AFTER and IP_ENGINE_SLOW_FRACTION, GET /api/engines/:engine/health, banner + Test the connection, Health and Changes tabs. e2e (engines.spec.ts) walks the unreachable path using the demo docs source control port (9501 down/up, restored). AC4 left open: capabilities read unknown with last known value and Retrieval renders, but the Settings tab does not exist yet (TASK-141). AC5 left open: state changes appear on Changes and Timeline; engine plans arrive with TASK-141 (the audit source already maps engine: targets).
<!-- SECTION:NOTES:END -->
