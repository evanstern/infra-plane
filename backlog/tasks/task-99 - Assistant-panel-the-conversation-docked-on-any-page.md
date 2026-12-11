---
id: TASK-99
title: 'Assistant panel: the conversation docked on any page'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T19:44:31Z'
updated_date: '2026-12-11T22:01:33Z'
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
- [x] #1 The panel opens and closes from the Assistant button and from Ctrl or Cmd+J on every page but Ask, and focus moves into it and returns to the button
- [x] #2 Docked, the panel stays open across pages and the conversation is never cleared by navigation; overlay closes on navigation and reopens with the same conversation
- [x] #3 The context bar stays in view while the conversation scrolls, names the current view, and expands to the tools list and collapses again
- [x] #4 After a page change the newest thing in the conversation is a Now looking at card for the new view
- [x] #5 At 390 px the panel is a full-height sheet that can be minimised to a bar, and a conversation begun in the panel opens on the Ask screen with its history
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 033 (specs/033-assistant-panel). Phases: 1 registry, mode, provider; 2 panel UI; 3 e2e, screenshots, check. Planned dispatches: sonnet phase 1; sonnet phases 2-3.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Claimed 2026-12-11 by lane A, built on TASK-97's branch head (PR 44) while it waits for CI. Spec decisions D1-D9; interim until TASK-94: no tools (D3), static suggestions per view kind (D4), turn context not stored (D6).

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Phase 1 (T001-T004) by that dispatch; served= from the implementer's report. qa-chat store is not route-bound; QaConversation navigates to /ask/<id> on claim, so the panel needs a no-navigate prop.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5

Phases 2-3 (T005-T010) by the sonnet dispatch; the haiku dispatch changed the panel placeholder to 'Ask a question' (spec D3: no view context is sent yet). served= from implementer reports. After merging main (TASK-97, TASK-91): pnpm check 90/91, store-postgres no-Docker baseline. Deviations: header is sticky; closed panel stays mounted (inert) so drafts survive; Escape closes overlay or sheet, never the docked panel.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

CI e2e fix by that dispatch: header was 57 px (border outside h-14), so the lying-over panel at 700-999 px overlapped it by 1 px; header now exactly 56 px. The 700-1000 px e2e now reaches Plans through the compact menu. Local Playwright: assistant-panel + shell specs 53 passed.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The assistant panel opens on every page but Ask from the header button or Ctrl/Cmd+J: the Ask conversation in a 420 px column, docked by default (pushes the page, stays across pages, hides the estate tree under 1600 px) or overlay (closes on navigation, reopens with the same conversation), the mode kept per operator and in Settings. A pinned context bar names the view (route handle.view registry) and says no tools yet; a Here I can card, a Now looking at card on view change with interim suggestions, marker lines, the scroll rule and the suggestion slot follow SPEC 11.4. Under 700 px it is a sheet with a minimised bar. Open in Ask and New conversation keep continuity. Spec 033.
<!-- SECTION:FINAL_SUMMARY:END -->
