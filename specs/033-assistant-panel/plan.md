# Implementation Plan: Assistant panel

**Branch**: `claude/project-thread-moenit` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)
**Task**: TASK-99 | **Runbook**: lane A

## Summary

Mount one assistant panel in the shell, reusing the Ask conversation. Add a view registry
(route handles plus a section fallback, interim suggestions), the pinned context bar, the "Here I
can" and "Now looking at" cards with their scroll and suggestion-slot rules, docked and overlay
modes kept like the theme, and the narrow sheet with a minimise bar.

## Technical Context

React Router 8 (SSR), `@ai-sdk/react` `useChat` via the built `qa-chat` store, `@infra-plane/ui`
(Conversation, PromptInput, citation chips, `sheet.tsx` and `dropdown-menu.tsx` from TASK-97),
Tailwind with the `nav` (700 px) and `tree` (1000 px) screens TASK-97 added; add a `wide`
(1600 px) screen. Vitest + Testing Library; Playwright e2e in CI.

## Design

### Modules (in `apps/web/app/`)

- `lib/views.ts`: `type ViewInfo = { key; name; icon; kind }`; `viewFromMatches(matches)` reads
  the deepest `handle.view(data)`, else section fallback from `lib/sections.ts`;
  `suggestionsFor(view)` returns the interim prompts of spec D4 per `kind` (estate, node, vm, vm
  tab, plans, plan, audit, settings, other). Header comment: TASK-94 replaces suggestions with
  assist profiles.
- Route handles: add `handle.view` to the VM layout and each VM tab, the node layout, Estate,
  Backups report and subject, Plans and plan page.
- `lib/assistant-mode.ts`: like `lib/theme.ts` (cookie + localStorage `ip-assistant-mode`,
  `docked` | `overlay`, default docked, `parse`/`apply`/`next`); root loader reads the cookie.
- `components/assistant/assistant-provider.tsx`: React context above the outlet holding
  `open`, `mode`, `minimised`, `conversationId`, the opener element ref (focus return), the
  pending "Now looking at" view and the session-only marker lines (spec D6); listens to
  location changes (closes in overlay mode, minimises the sheet under 700 px, updates the view).
- `components/assistant/assistant-button.tsx`: fills `AssistantSlot`; Ctrl/Cmd+J handler on
  `window`; disabled with `aria-describedby` on Ask (D8).
- `components/assistant/assistant-panel.tsx`: the region (`<aside aria-label="Assistant">`),
  header (title, New conversation, Open in Ask, mode toggle, Close), `context-bar.tsx`
  (disclosure button, expanded text of D3, max height min(240px, 32vh), Escape collapses, polite
  live region announcing "Now looking at <view>." once the conversation has a turn, flash
  skipped under reduced motion), the conversation (reuse `QaConversation`; add a `variant:
  "panel"` prop or compose its exported parts — do not fork rendering), `here-i-can-card.tsx`,
  `now-looking-card.tsx`, `suggestion-slot.tsx` (fixed height; prompts row, or "Jump to the
  end", or empty per spec US3.7).
- `components/assistant/assistant-sheet.tsx`: under 700 px, the full-height sheet with minimise,
  and the minimised bar above the bottom tab bar (empty conversation closes fully).
- `shell.tsx` / `components/shell/*`: wrap with the provider; lay out page and docked panel side
  by side from 1000 px (page shrinks); hide the tree column when docked under 1600 px (the Tree
  button shows instead).
- `routes/settings.tsx`: add the mode choice.

### Rules to implement exactly (from SPEC §11.4)

- A card is shown when the current view key differs from the view key of the last turn; one
  card only; removed when the view returns to the last turn's key; none on an empty
  conversation (that shows "Here I can").
- On asking, the card is replaced by a marker line before the new turn.
- Scroll: on a view change, if the reader is within 24 px of the end, scroll so the card is in
  view (its heading at the top if it is taller than the space); otherwise do not move.

### Tests

- Unit: `views` (handles, fallback, suggestions), `assistant-mode` (parse, cookie, default),
  provider (overlay closes on navigation, docked stays, card rules: one card, removal on return,
  marker on ask, no card when empty), context bar (pinned structure, expand/collapse, Escape,
  live region text), button (shortcut toggles, focus in and back, disabled on Ask),
  suggestion slot states, sheet (minimise, bar text, empty closes).
- e2e (`e2e/assistant-panel.spec.ts`): open with Ctrl+J, ask with the fake model, navigate docked
  and see the conversation kept and the "Now looking at" card newest; overlay closes on
  navigation and reopens with the same conversation; 390 px sheet minimise and restore; Open in
  Ask shows the history; no overlap with header controls at the five widths.

## Constitution Check

No server or contract change; no new tokens; placeholders only. Pass.
