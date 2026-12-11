---
id: TASK-94
title: Assist profiles and UI intents for the pop-out chat
status: To Do
assignee: []
created_date: '2026-12-11T17:43:25Z'
updated_date: '2026-12-11T19:53:04Z'
labels:
  - roadmap
  - assistant
milestone: m-3
dependencies:
  - TASK-91
  - TASK-99
references:
  - docs/design/assistant/capabilities.md
ordinal: 93000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** A view tailors the assistant by exporting a profile; the pop-out reads the current route's profile.

**Scope.** Profile schema (id, context, tools, intents, suggestions, preamble); route export; context snapshot of ids re-read on the server; ui intents (select, filter, highlight, navigate) as client-side tools; profile and context stored per turn. The pop-out panel itself comes from the product spec.

**Proposal.** Scope comes from docs/design/assistant/capabilities.md (2026-12-11). Write the spec with Spec Kit when its turn comes. Dependencies are proposed, not operator decisions.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Two views ship profiles and the assistant's tool set differs between them
- [ ] #2 Context sent by the browser holds ids only, and the server reads the facts through ports
- [ ] #3 A view with no profile gets the base tool set
- [ ] #4 A ui intent changes the page and writes nothing on the server
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Fills the assistant panel that TASK-99 builds: the profile per view, the 'Tools here' content of the context bar, suggestion chips with effect marks, context chips in the prompt field, UI intents with their undo on the page, and the suggestions on the 'Now looking at' card (docs/design/product/SPEC.md sections 11.3 to 11.9). Carries the suggestion chip, effect marks and context chip (docs/design/design-system/additions-proposal.md section 4.9). Dependency added: TASK-99, because a profile needs the panel that reads it.
<!-- SECTION:NOTES:END -->
