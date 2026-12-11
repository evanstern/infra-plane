# Feature Specification: Command bar

**Feature Branch**: `claude/project-thread-moenit` (task TASK-100)

**Created**: 2026-12-11

**Status**: Draft

**Input**: TASK-100, scoped by `docs/design/product/SPEC.md` §5.1, §5.2, §5.6 (header widths),
§13 (accessibility: the command bar is modal, WAI-ARIA combobox) and
`docs/design/design-system/additions-proposal.md` §4.2. Confirmed drawing:
`docs/design/product/confirmed/hybrid.html`.

## Context

The shell (TASK-97) left a command-bar slot in the header; the assistant panel (TASK-99) and
the Inbox (TASK-98) exist. The command bar lets the operator reach any entity, page, report or
action by typing, and hands a question to the assistant. It shows no answers itself and never
writes.

## Decisions this spec makes

- **D1. Sources of results, all already loaded or listed by built APIs:**
  - **Go to · entities**: nodes and VMs from the estate tree data (`useEstateTree`), each with its
    address; VM tabs as secondary results when the query names a tab ("demo-web backups").
  - **Go to · pages**: the available top-bar sections, the user-menu pages (Audit, Agent keys,
    Settings), "Ask" and "All conversations".
  - **Go to · reports**: under a "Reports" heading, every built report (today: Backups). A report
    joins the list when its route exists, like the top-bar links (spec 032 D1).
  - **Go to · recent conversations**: the five most recent from the built conversations list.
  - **Run**: the actions the current entity offers, from one registry (`lib/commands.ts`) keyed by
    entity kind. Today: on a VM, Shut down, Reboot, Start (as the built VM actions allow for its
    state), Back up now (if backups are enabled), Take a snapshot. Each carries the "makes a
    plan" mark.
- **D2. Run never writes.** Choosing a Run result navigates to the entity's page with
  `?run=<action>`; the page shows the built action with a one-line prompt ("Plan a reboot of
  demo-web?") and its normal button, focused. The plan is made only by that button, as today.
  Nothing is posted from the bar.
- **D3. Ask.** The Ask group shows one row, "Ask: <text>", when the text matches nothing or ends
  in "?". Enter opens the assistant panel and asks the text there, in the current view (the
  panel names the view; view context reaches the model with TASK-94, panel spec D3). On the Ask
  screen, the text goes into the Ask screen's prompt and is asked.
- **D4. Matching.** Case-insensitive; a result matches when every word of the query is a prefix
  of a word in its name or kind ("dem web" → demo-web). Ranking: exact name, then prefix, then
  word-prefix; within the scope entity first (D5); at most 8 per group. With an empty query the
  bar lists recent conversations, the pages, and Run for the current entity.
- **D5. Scope chip.** Opened on an entity page, the bar shows a removable chip naming the entity
  ("demo-web"); go-to results inside it (its tabs) rank first and Run lists its actions. Backspace
  in an empty input removes the chip.
- **D6. Keyboard and modality.** Ctrl or Cmd+K opens it from anywhere, including inputs; Escape
  closes it and returns focus to where it was. It is a modal dialog holding a WAI-ARIA combobox
  with a listbox: arrows move the active result (`aria-activedescendant`), Enter opens it, Home and
  End jump; group headings are not focusable. Ctrl/Cmd+K while open closes it.
- **D7. Header widths (SPEC §5.6).** The header field reads "Go to, run or ask" with a `kbd` hint;
  under 900 px the hint goes; under 800 px the field is an icon button with the accessible name
  "Go to, run or ask".

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Go anywhere by typing (Priority: P1)

**Acceptance Scenarios**:

1. **Given** any page, **When** Ctrl or Cmd+K is pressed, **Then** the bar opens with focus in its
   input; **When** Escape is pressed, **Then** it closes and focus returns to the element that had
   it.
2. **Given** the text "demo-w", **Then** Go to lists demo-web first; Enter opens its page.
3. **Given** "backups", **Then** the Backups report shows under Reports and Enter opens it.
4. **Given** an empty query, **Then** recent conversations, pages and (on an entity page) Run show.

### User Story 2 - Run an action without writing (Priority: P1)

**Acceptance Scenarios**:

1. **Given** a VM page and the bar opened, **Then** a scope chip names the VM and Run lists its
   actions, each marked "makes a plan".
2. **Given** "Reboot" chosen, **Then** the browser is on the VM page with the reboot prompt and its
   button focused, and no request other than reads was sent (asserted by test).

### User Story 3 - Hand a question to the assistant (Priority: P1)

**Acceptance Scenarios**:

1. **Given** "why is demo-db flagged?", **Then** the Ask group shows "Ask: why is demo-db
   flagged?" and Enter opens the assistant panel with that question asked in the current view.
2. **Given** text that matches nothing, **Then** the Ask row is the only result.

### Edge Cases

- The tree data has not loaded: entity results are absent and the pages still list; no error.
- The VM in scope is stale (hypervisor unreachable): Run lists its actions as the VM page would
  (disabled with the reason if the page disables them).
- Opening the bar while the assistant sheet is open on a narrow screen: the bar is above it; Escape
  returns focus to the sheet.

## Requirements _(mandatory)_

- **FR-001**: The header slot MUST hold the command-bar field (D7) opening a modal combobox (D6).
- **FR-002**: Results MUST come from D1's sources in three groups with the Reports heading under
  Go to, matched and ranked per D4.
- **FR-003**: Run MUST come from one command registry keyed by entity kind and MUST NOT write (D2).
- **FR-004**: Ask MUST hand the text to the assistant panel, or the Ask screen when on it (D3).
- **FR-005**: The scope chip MUST behave per D5.
- **FR-006**: Signal tokens only; the token check passes.

## Success Criteria _(mandatory)_

- **SC-001**: Every card acceptance criterion has a unit or e2e test.
- **SC-002**: A test asserts the bar issues no non-GET request for any result.
- **SC-003**: At 1600, 1440, 1280, 820 and 390 px the header field or icon overlaps no control.
- **SC-004**: `pnpm check` passes apart from the known store-postgres baseline.

## Assumptions

- The built VM action availability rules (state, backups enabled) are reused, not re-derived.
- Six reports are listed as they are built; today only Backups exists.
