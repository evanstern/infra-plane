# Tasks: Assist profiles and UI intents

**Spec**: [spec.md](spec.md) · **Plan**: [plan.md](plan.md)

## Phase 1: Core, contracts, API (US1-US4)

- [x] T001 Contracts: profile ids, per-profile context schemas, turn request profile/context,
      answer profileId/context, `ui-intent` part, profile view for the panel
- [x] T002 Core: profile registry (seven profiles), tool-set resolution with base set, writes,
      15 cap; plan-kind scoping refusal; Inbox record ops in inbox profiles only; core test on
      record ops updated accordingly
- [x] T003 Core: context readers (ids re-read through services into live chunks); strict
      context validation
- [x] T004 Core: `ui.*` intent operations recorded not run; `ui-intent` events; validation
      against the profile's intents
- [x] T005 Core: profileId and context stored per turn; answer view
- [ ] T006 API: turn request accepts profile and context; `GET /api/assist/profiles/:id`;
      `ui-intent` parts; tests for AC #1-#4

## Phase 2: Web and UI

- [ ] T007 packages/ui: EffectMark, SuggestionChip, ContextChip; contrast pair; gallery; tests
- [ ] T008 Web: route handles; panel reads the deepest profile; context sent; context bar
      "Tools here", count, profile id, context, Leave this view out; suggestions with marks in
      Here I can, Now looking at and the slot; context chip for selections
- [ ] T009 Web: intent handlers on Inbox (select, filter), Timeline (filter, select), backups
      report (filter), navigate everywhere; view action line with Undo; page undo controls
- [ ] T010 Ask history shows where each question was asked; tests; the panel e2e gains a
      profile assertion
- [ ] T011 Screens: panel on Inbox and on a VM page with Tools here expanded; a ui.filter on the
      Timeline with the action line; 1440 px docked and 390 px sheet; light and dark
- [ ] T012 Biome, `pnpm check`, deny-list
