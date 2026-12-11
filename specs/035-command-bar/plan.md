# Implementation Plan: Command bar

**Branch**: `claude/project-thread-moenit` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)
**Task**: TASK-100 | **Runbook**: lane A

## Design (all in `apps/web/app`)

- `lib/commands.ts`: the Run registry, `RUN_COMMANDS: Record<EntityKind, RunCommand[]>` with
  `{ id, label, available(entity) , href(entity) }` where `href` is the entity page with
  `?run=<id>`. VM: shutdown, reboot, start, backup, snapshot, reusing the availability rules the
  VM actions component applies today (extract them into a shared pure helper if they are inline).
  Header comment: how a card adds a Run command.
- `lib/command-search.ts`: pure `search(query, sources, scope) → { goTo, reports, run, ask }` per
  spec D4 (word-prefix matching, ranking, caps, empty-query defaults) and the Ask rule (no match
  or ends in "?").
- `components/command-bar/command-bar.tsx`: the header field (fills `CommandBarSlot`; D7 widths:
  field from 800 px, kbd hint from 900 px, icon button below 800 px) and the dialog (Radix dialog
  from `@infra-plane/ui`), input as `role="combobox"` with `aria-controls` the listbox,
  `aria-activedescendant`, group headings as `role="presentation"` labels, results as `option`s
  with kind icon, mono name, muted second line, the "makes a plan" mark on Run. Global
  Ctrl/Cmd+K listener (works inside inputs; toggles), focus return on close.
- Sources: `useEstateTree` (entities), `lib/sections.ts` + `lib/user-menu.ts` (pages), a small
  reports list derived from routes that exist (Backups), recent conversations from the built
  conversations API (fetched when the bar opens, top 5), and the current view/entity from
  `lib/views.ts` (`viewFromMatches`) for the scope chip.
- Ask: `useOptionalAssistant()`; if present and not on Ask, `openPanel(opener)` then ask the text
  through the panel (add an `askText(text)` action to the provider that the panel's conversation
  consumes: it fills the prompt and submits once). On the Ask screen, put the text into the Ask
  prompt and submit (expose the same through a small event or the provider).
- VM page: read `?run=` in the VM Overview tab; show a one-line prompt above the actions ("Plan a
  reboot of demo-web?") and focus the matching built button. Nothing posts until that click.

## Tests

- Unit: `command-search` (matching, ranking, caps, empty query, Ask rule), `commands` (availability
  per VM state), command bar component (open/close with Ctrl/Cmd+K and Escape, focus return,
  arrow/Enter/Home/End, scope chip and Backspace, Run navigates with `?run=`, Ask calls the
  provider), and a fetch spy asserting no non-GET request from any result.
- VM Overview with `?run=reboot`: prompt shown, button focused, no request until click.
- e2e `e2e/command-bar.spec.ts`: Ctrl+K from Inbox, go to demo-web, Run reboot lands on the prompt,
  ask a question opens the panel with the turn; header overlap at five widths.
