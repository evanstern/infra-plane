---
id: TASK-94
title: Assist profiles and UI intents for the pop-out chat
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T17:43:25Z'
updated_date: '2026-12-11T23:15:08Z'
labels:
  - roadmap
  - assistant
milestone: m-3
dependencies:
  - TASK-91
  - TASK-99
references:
  - specs/042-assist-profiles/spec.md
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

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 042. Two sonnet dispatches: phase 1 (core, contracts, API), phase 2 (web and UI, screens). Orchestrator reviews after each and compares screens with docs/design/product/confirmed/.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Fills the assistant panel that TASK-99 builds: the profile per view, the 'Tools here' content of the context bar, suggestion chips with effect marks, context chips in the prompt field, UI intents with their undo on the page, and the suggestions on the 'Now looking at' card (docs/design/product/SPEC.md sections 11.3 to 11.9). Carries the suggestion chip, effect marks and context chip (docs/design/design-system/additions-proposal.md section 4.9). Dependency added: TASK-99, because a profile needs the panel that reads it.

2026-12-11: claimed under the wave 1 runbook, lane B, after TASK-99 (lane A) merged and TASK-95 merged (PR #52). The Inbox record operations (inbox_snooze, inbox_dismiss) go into the inbox and inbox.item profiles only, following SPEC 11.6 and operator answer 2 (writes restricted to the view); they stay out of every agent tool set.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 1 (T001-T006, core and API) done: commits a05c574..bda3dfc. pnpm check 90/91 (store-postgres needs Docker). MCP golden unchanged. Judgment calls: wire names ui_filter etc. map back to ui.* ids; claims with no profile keep CHAT_BASE_TOOL_SET (MCP), the API defaults to base; intents emit at step time and write no audit entry; context chunks allocated after tool chunks; reads the spec lists with no existing operation (rank reason, plan dependencies, image history, log query, label, acknowledge) left out.
<!-- SECTION:NOTES:END -->
