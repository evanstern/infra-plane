# Feature Specification: Assistant panel

**Feature Branch**: `claude/project-thread-moenit` (task TASK-99)

**Created**: 2026-12-11

**Status**: Draft

**Input**: TASK-99, scoped by `docs/design/product/SPEC.md` §11.1 to §11.4 and §11.12 to §11.14,
the decision record `docs/decisions/task-96-product-ia.md` (decision 9 and the required change),
and `docs/design/design-system/additions-proposal.md` §4.8. Confirmed drawing:
`docs/design/product/confirmed/hybrid.html`.

## Context

The cited Q&A lives on the Ask screen. The product design makes it available on every page as
a right-side panel: the same conversation in a narrower column, docked by default, always saying
which view it is looking at. TASK-99 builds the container on today's cited Q&A. What fills its
slots later comes from other cards: profiles, tools and UI intents (TASK-94), display blocks
(TASK-92, TASK-95), confirmations and plan blocks (TASK-93). ADR-0022 to ADR-0025 (TASK-89) are
accepted; this feature touches none of their mechanisms.

## Decisions this spec makes

- **D1. The panel lives in the shell.** It is mounted once by the shell, above the routed page,
  so navigation never unmounts it. Its conversation is the Ask screen's conversation component
  (`QaConversation` and the `qa-chat` store), not a copy.
- **D2. A view is described in one place.** A route may export a `handle.view` that, given its
  loader data, returns `{ key, name, icon }`; the panel reads the deepest match that has one.
  Otherwise the view is named after its section (sections.ts). The key identifies the view for
  the "Now looking at" rule (a page change adds a card only when the key changes). VM tabs give
  "demo-web · Backups tab"; node pages "node-a"; the Estate page "Estate".
- **D3. Before TASK-94 there are no tools.** The context bar shows the view's name and "No tools
  yet" in place of a count. Expanded, it says "This view has no tools yet. Answers come from the
  cited sources." and "Context sent: none". It does not show "Leave this view out" (there is no
  context to leave out). TASK-94 replaces this text with the profile's tools.
- **D4. Interim suggestions.** Until profiles exist, each view kind has two or three suggested
  prompts in one module (`lib/views.ts`), filled with the entity's name ("What do the docs say
  about demo-web?", "When was demo-web last backed up?"). They feed the "Here I can" card, the
  "Now looking at" card and the slot above the prompt field. TASK-94 replaces them with profiles.
- **D5. The mode is kept per operator like the theme.** Docked or overlay is stored in
  localStorage and a cookie (`ip-assistant-mode`), read by the root loader for server rendering,
  toggled in the panel header and in Settings. Default docked.
- **D6. Where a turn was asked is not stored yet.** SPEC §11.4's last rule (each turn stores its
  profile id and context) needs a contract change and a profile id; it lands with TASK-94. The
  one-line "Now looking at" marker before a turn is kept in the panel's memory for the session
  only.
- **D7. Panel width and breakpoints.** Docked: 420 px, pushing the page, from 1000 px; under 1600
  px the estate tree is hidden while docked and reached by the Tree button. Under 1000 px the
  panel lies over the page whatever the mode, stays open across pages, and the toggle is hidden.
  Under 700 px it is a full-height sheet with a minimise control and a minimised bar above the
  bottom tab bar (§11.12); "Open in Ask" and navigation minimise it.
- **D8. Ask screen.** On `/ask` and `/ask/:id` the Assistant button stays in the header,
  disabled, with an accessible description "The conversation is open full size here". Ctrl or
  Cmd+J does nothing there.
- **D9. Opening and closing.** The header button and Ctrl or Cmd+J toggle the panel. On open,
  focus goes to the prompt field; on close, it returns to the control that opened it. Escape in
  the panel collapses an expanded context bar first, then closes an overlay or sheet; it does not
  close a docked panel (Close does).

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Ask from any page (Priority: P1)

**Acceptance Scenarios**:

1. **Given** any page but Ask, **When** the operator presses the Assistant button or Ctrl/Cmd+J,
   **Then** the panel opens with focus in the prompt field; pressing again closes it and focus
   returns to the button.
2. **Given** an empty panel, **Then** it shows a "Here I can" card with the view's suggestions;
   choosing one puts it in the prompt field.
3. **Given** a question asked, **Then** the answer streams with citations exactly as on Ask, and
   the states of SPEC §11.14 that exist today render as on Ask (streaming, answered, refusal,
   abstain, model unavailable with the reason in text).
4. **Given** the Ask screen, **Then** the button is disabled with its description and the
   shortcut does nothing.

### User Story 2 - Docked stays, overlay floats (Priority: P1)

**Acceptance Scenarios**:

1. **Given** docked at 1440 px, **When** the operator navigates, **Then** the panel stays open
   and the conversation is unchanged.
2. **Given** overlay, **When** the operator navigates, **Then** the panel closes; reopening shows
   the same conversation.
3. **Given** the mode toggle, **Then** its label is the current mode and its accessible name says
   what it switches to; the choice holds across pages and reloads and shows in Settings.
4. **Given** docked under 1600 px on an estate page, **Then** the tree column is hidden and the
   Tree button opens it as a drawer.

### User Story 3 - The panel always says what it is looking at (Priority: P1)

**Acceptance Scenarios**:

1. **Given** the panel open with a long conversation, **When** it scrolls, **Then** the context
   bar stays pinned under the panel header and names the current view.
2. **Given** the context bar, **When** activated, **Then** it expands to the tools text of D3 and
   collapses again on activation or Escape; expanding does not move a reader at the end away
   from the end.
3. **Given** a conversation with a turn, **When** the page changes to a different view, **Then**
   the newest item in the conversation is a "Now looking at <view>" card with that view's
   suggestions, and the bar's text changes in place with a polite announcement.
4. **Given** several page changes with no question, **Then** there is one card, for the current
   view; returning to the view of the last turn removes it.
5. **Given** a question asked after a card, **Then** the card is replaced by a one-line marker
   "Now looking at: <view>" before the new turn.
6. **Given** the reader within 24 px of the end, **Then** a page change keeps them at the end
   with the card in view; a reader scrolled up is not moved.
7. **Given** a conversation with a turn and the reader at the end, **Then** the suggestions sit
   in a fixed-height row above the prompt field; scrolled up, the slot holds "Jump to the end";
   it is empty while the card is last and in view and while an answer streams.

### User Story 4 - Narrow screens and continuity (Priority: P2)

**Acceptance Scenarios**:

1. **Given** 390 px, **Then** the panel is a full-height sheet with a minimise control;
   minimised, it is a bar "Assistant · <view>" above the bottom tab bar, and tapping it restores
   the conversation where it was. An empty panel closes fully instead.
2. **Given** a conversation begun in the panel, **When** "Open in Ask" is chosen, **Then**
   `/ask/:conversationId` shows it with its history and the History rail lists it.
3. **Given** "New conversation", **Then** the panel starts a new one and the old one stays in the
   History rail.

### Edge Cases

- A page that fails to load: the panel stays and keeps its conversation; the view is named by
  the section.
- Signed out: no panel and no button.
- A streaming answer when the operator navigates (docked): the stream continues.
- Overlay closed mid-stream: the stream continues; reopening shows its progress.
- Reduced motion: the context bar's flash is left out.

## Requirements _(mandatory)_

- **FR-001**: The shell MUST mount one panel above the routed page (D1) and fill the TASK-97
  header's assistant slot with the Assistant button and its shortcut (D8, D9).
- **FR-002**: The panel MUST reuse the Ask screen's conversation, stream, citation and state
  rendering, with no second implementation.
- **FR-003**: Docked and overlay MUST behave per SPEC §11.2 and D7, the mode kept per D5.
- **FR-004**: The panel header MUST hold "Assistant", New conversation, Open in Ask, the mode
  toggle and Close; the context bar MUST be pinned under it (SPEC §11.3, D3).
- **FR-005**: The "Here I can" card, the "Now looking at" card, the marker line, the scroll rule
  and the suggestion slot MUST follow SPEC §11.4 with the interim suggestions of D4.
- **FR-006**: View descriptions MUST come from route handles with a section fallback (D2).
- **FR-007**: Under 700 px the panel MUST be a sheet with a minimise bar (SPEC §11.12, D7).
- **FR-008**: Settings MUST show the mode choice beside the theme.
- **FR-009**: New components MUST use Signal tokens only; the token check passes.

## Success Criteria _(mandatory)_

- **SC-001**: Each card acceptance criterion is covered by a unit or e2e test.
- **SC-002**: A conversation survives ten page changes docked without losing a turn.
- **SC-003**: At 1600, 1440, 1280, 820 and 390 px the panel overlaps no header control.
- **SC-004**: Test totals rise; `pnpm check` passes apart from the known store-postgres baseline.

## Assumptions

- The built `qa-chat` store already keeps a chat per conversation id independent of the route;
  if it is route-bound, lifting it to a shell-level provider is part of this feature.
- `QaConversation` can take a compact layout prop; if it cannot, the panel wraps its parts
  rather than forking it.
