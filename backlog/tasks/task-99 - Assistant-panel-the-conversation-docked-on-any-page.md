---
id: TASK-99
title: 'Assistant panel: the conversation docked on any page'
status: To Do
assignee: []
created_date: '2026-12-11T19:44:31Z'
labels:
  - roadmap
  - assistant
  - web
milestone: m-3
dependencies:
  - TASK-97
references:
  - docs/design/product/SPEC.md
  - docs/decisions/task-96-product-ia.md
  - docs/design/assistant/capabilities.md
ordinal: 98000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The operator opens the assistant on any page as a right-side panel. It is the Ask conversation in a narrow column, it stays open across pages when docked, and it always says which view it is looking at.

**Scope.** The panel container: the Assistant button and Ctrl or Cmd+J; docked by default with a toggle in the product to overlay, the choice kept per operator; the pinned one-line context bar that expands to the tools list; the "Now looking at" card added at the bottom of the conversation on a page change, with the view's suggestions; suggestions above the prompt field while the conversation is at its end; the context chip slot in the prompt field; "Open in Ask" and "New conversation"; the full-height sheet and its minimised bar on narrow screens; the panel states (closed, empty, streaming, answered, refusal, model unavailable). The profile data, tools and UI intents that fill these slots come from TASK-94; display blocks from TASK-92 and TASK-95; confirmations and plan blocks from TASK-93.

**Proposal.** Scope comes from docs/design/product/SPEC.md (2026-12-11), written against docs/decisions/task-96-product-ia.md. Write the spec with Spec Kit when its turn comes. Dependencies are proposed, not operator decisions.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The panel opens and closes from the Assistant button and from Ctrl or Cmd+J on every page but Ask, and focus moves into it and returns to the button
- [ ] #2 Docked, the panel stays open across pages and the conversation is never cleared by navigation; overlay closes on navigation and reopens with the same conversation
- [ ] #3 The context bar stays in view while the conversation scrolls, names the current view, and expands to the tools list and collapses again
- [ ] #4 After a page change the newest thing in the conversation is a Now looking at card for the new view
- [ ] #5 At 390 px the panel is a full-height sheet that can be minimised to a bar, and a conversation begun in the panel opens on the Ask screen with its history
<!-- AC:END -->
