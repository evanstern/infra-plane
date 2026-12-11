# Tasks: Display blocks, phase 1

**Spec**: [spec.md](spec.md) · **Plan**: [plan.md](plan.md)

## Phase 1: Contracts and core (US1, US2, US3)

- [x] T001 Contracts: payload schemas for table, entity, log, steps; `data-display` part in
      `qaDataPartSchemas`; `displays` on the answer view; wire test keys updated
- [x] T002 Core: stored redacted `result` on tool steps (256 KB cap), stripped from every view;
      redacted 16 KB raw result on the step view
- [x] T003 Core: `Operation.display` and projectors for the nine chat operations, with
      `openFullSize` hrefs to existing pages; unit tests incl. "every payload value exists in the
      stored result" and column/filter validation
- [x] T004 Core: `show` operation in `chat.base` (strict input; unknown handle refused; audited);
      display requests projected after the tool phase; `display` events; `displays` on the record;
      MCP `ask_question` returns fallbacks; tests for AC #1-#3 with the fake LLM

## Phase 2: Surfaces (US1, US3, US4)

- [ ] T005 apps/api maps `display` events to `data-display` parts; tests
- [ ] T006 packages/ui: BlockFrame, TableBlock, EntityBlock, LogBlock, StepsBlock (Raw result),
      display registry with text fallback; gallery entries; tests; token/contrast checks
- [ ] T007 apps/web renders displays in Ask answers, live and on reload; unknown kind → fallback;
      tests
- [ ] T008 Screens: Ask with table, entity and log blocks, 1280 px and 390 px, light and dark,
      into `specs/039-display-blocks-phase-1/screens/`
- [ ] T009 Biome, `pnpm check`, deny-list
