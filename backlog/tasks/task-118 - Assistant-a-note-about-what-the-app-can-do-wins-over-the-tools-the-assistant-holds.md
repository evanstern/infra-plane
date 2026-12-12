---
id: TASK-118
title: >-
  Assistant: a note about what the app can do wins over the tools the assistant
  holds
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-12T04:46:00Z'
updated_date: '2026-12-12T21:38:12Z'
labels:
  - cited-qa
  - assistant
dependencies: []
priority: medium
ordinal: 114000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found 2026-12-12 in live tests 3 and 4 of assistant tool calling in production. Two answers stated that the app has no snapshot delete action and advised removal by hand on the hypervisor. The claim came from older notes in the knowledge source, written before snapshot delete merged. The notes were correct when written. The view where test 4 ran offers snapshot.delete as a plan kind, so the assistant held the means to check. The citation judge marked the claim supported, because the note says it. The operator was told to work outside the app for a task the app can do.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A claim about what the app can do rests on the operations and plan kinds offered in the turn, not on a note
- [ ] #2 When a note contradicts the offered operations, the answer says the note is out of date
- [ ] #3 A test or eval case reproduces the live case: a note that denies an action the view offers
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 094: a live 'live:capabilities' chunk on turns with tools lists the view's plan kinds, record writes and reads (and where other plan kinds live); answer rule: claims about what the app can do cite it, a contradicting note is called out of date via the disagreement form. One sonnet dispatch.
<!-- SECTION:PLAN:END -->
