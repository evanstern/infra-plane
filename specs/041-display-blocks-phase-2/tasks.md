# Tasks: Display blocks, phase 2

**Spec**: [spec.md](spec.md) · **Plan**: [plan.md](plan.md)

## Phase 1: Contracts and core (US1-US3)

- [ ] T001 Contracts: chart, stat, diff, diagram payload schemas; `show` input `against`
- [ ] T002 Core: projectors per spec decision 2 (chart from get_backup_subject, stat from
      list_vms/list_backups/list_plans, diagram from list_vms and get_plan); limits and caps
- [ ] T003 Core: server-side diff of two stored results of the same operation; `show` diff path;
      refusals (different operations, unknown handle)
- [ ] T004 Tests: AC #1 and #2 with the fake LLM; property test extended to the new kinds; a
      `show` carrying nodes, edges or diagram text is invalid

## Phase 2: UI and web (US1-US4)

- [ ] T005 Chart tokens (`--chart-1`, `--chart-2`, `--chart-threshold` as aliases) and graphic
      contrast pairs; `size-trend` adopts them
- [ ] T006 packages/ui: ChartBlock (shadcn Chart), StatBlock, DiffBlock (Diff view),
      DiagramBlock (React Flow + dagre, read-only, text list); registry lines; gallery; tests
      incl. 400 px layouts (AC #3)
- [ ] T007 apps/web: Ask and the assistant panel render the new kinds live and on reload; tests
- [ ] T008 Screens: each block in Ask at 1280 px and in the panel at 400 px, light and dark
- [ ] T009 Biome, `pnpm check`, deny-list
