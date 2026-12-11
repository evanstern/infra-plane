# Implementation Plan: Assist profiles and UI intents

**Spec**: [spec.md](spec.md) · **Task**: TASK-94 · **ADRs**: 0022 (items 5, 10), 0025

## Summary

Profiles as data in the core; per-turn tool sets resolved from the profile with write scoping;
context of ids validated and re-read on the server; `ui.*` intents recorded in the core and
applied in the browser; the panel's context bar, suggestions, marks and context chip filled from
the profile; profile and context stored per turn.

## Technical context

`packages/core/src/app/operations/*` (tool-sets, plans, inbox, timeline, show), `app/qa.ts`,
`app/qa-tools.ts`; `packages/contracts` (qa turn request, answer view, new `assist.ts`);
`apps/api` qa routes and `qa-stream.ts`; `apps/web` routes (`handle`), `components/assistant/*`
(panel, context bar, cards, suggestion slot), Inbox, Timeline and backups report pages for intent
handlers; `packages/ui` for effect marks, suggestion chip, context chip; `contrast-pairs.json`.

## Design

- **Core `app/assist/`**: `profiles.ts` (registry of the seven profiles in spec decision 4),
  `resolveProfileToolSet(profile, registry, features)` (tools first, base set, writes; 15 cap;
  `plan_change` only with kinds; record ops only from `writes`), `contextReaders` per profile
  (ids → live chunks through services), `ui-intents.ts` (`ui.select`, `ui.filter`,
  `ui.highlight`, `ui.navigate`, `ui.group`, `ui.sort` operations with effect `ui` and strict
  inputs; the tool phase validates against the profile's `intents`, records the step, emits a
  `ui-intent` event, and never calls `run`).
- **Plan kind scoping**: `plan_change` input action checked against `profile.writes.planKinds`
  before invoke; refused and audited otherwise.
- **Turn request**: `{ question, conversationId?, profileId?, context? }`; absent profile →
  `base`; context parsed with the profile's strict schema; "left out" flag sends base context
  with the view's tools.
- **Storage**: answer record `profileId`, `context`; answer view shows them; Ask history shows
  "Asked on <view>".
- **Web**: route modules export `handle: { assist: "<profile id>" }`; the panel provider reads the
  deepest match via `useMatches`, builds context from the route (params and the page's selection
  through a small `useAssistSelection` store), and sends it; context bar lists tools from a
  `GET /api/assist/profiles/:id` view (names, effect marks, plan kinds, count, limit); suggestion
  chips with marks (strongest effect per suggestion, declared in the profile); context chip for a
  selection; "Leave this view out"; intent handlers per page register with an
  `useAssistIntents` hook; the conversation shows a view action line with Undo; pages show their
  own undo ("Clear filter").
- **UI**: `EffectMark`, `SuggestionChip`, `ContextChip` in packages/ui per §4.9; the
  `--bg-chip`/`--fg-muted` pair declared.

## Phases

1. Core and contracts: profiles, tool-set resolution and scoping, context readers, ui intents,
   per-turn storage, API; tests for AC #1 to #4 at the core and API level.
2. Web and UI: route handles, panel wiring, context bar "Tools here", suggestions, marks,
   context chip, leave-out, intent handlers and undo, screens.

## Gates

`pnpm check`; MCP golden and agent tool sets unchanged; e2e in CI (the panel e2e from TASK-99
must keep passing and gains one profile assertion).
