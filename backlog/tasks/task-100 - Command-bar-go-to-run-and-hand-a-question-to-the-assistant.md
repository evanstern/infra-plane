---
id: TASK-100
title: 'Command bar: go to, run, and hand a question to the assistant'
status: To Do
assignee: []
created_date: '2026-12-11T19:44:32Z'
labels:
  - roadmap
  - web
milestone: m-1
dependencies:
  - TASK-97
references:
  - docs/design/product/SPEC.md
ordinal: 99000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** From any page the operator reaches any entity, report or action by typing. A question typed in the bar goes to the assistant; the bar itself shows no answers.

**Scope.** The field in the header and Ctrl or Cmd+K; three result groups: go to (entities, pages, reports), run (actions, each of which opens a plan or a form and never runs a write itself), and ask (hands the text to the assistant panel, or to the Ask screen until the panel exists); a scope chip naming the current entity when the bar is opened on an entity page; keyboard use throughout. The six reports are listed under Reports so that no report is reachable by one path only.

**Proposal.** Scope comes from docs/design/product/SPEC.md (2026-12-11), written against docs/decisions/task-96-product-ia.md. Write the spec with Spec Kit when its turn comes. Dependencies are proposed, not operator decisions.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Ctrl or Cmd+K opens the bar from any page, and Escape closes it and returns focus to where it was
- [ ] #2 Typing a name lists matching entities, pages and reports, and Enter opens the first
- [ ] #3 An action chosen in the bar opens its plan or form; nothing is written from the bar
- [ ] #4 Text that matches nothing, or ends in a question mark, is handed to the assistant with the current view as context
<!-- AC:END -->
