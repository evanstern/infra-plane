# Tasks: Answer-quality evals

## Phase 1: Scoring, runner, CI

- [x] T001 Contracts: golden set, case, thresholds, eval-run record and views; tests
- [x] T002 Core: scoring of the five metrics on answer records; tests per metric
- [x] T003 Core: runner through the Qa service (eval tag hidden from history, concurrency,
      deadlines, cancel); tests with fakes
- [x] T004 Core: judge prompt and tolerant parse; replay tests of reply shapes
- [x] T005 Demo golden set and thresholds over fake sources; `pnpm eval:demo` in `pnpm check`;
      a test proving it fails when a required citation is dropped

## Phase 2: Records, API, web

- [x] T006 Core and API: eval-run records, `IP_EVAL_SETS`, routes, audit, operator-only
- [x] T007 Web: Settings > Answer quality with runs, metrics, trend and case table
- [ ] T008 e2e: run the demo set from Settings and see its metrics
- [ ] T009 Screens; 1440 and 390; light and dark
- [ ] T010 Biome, `pnpm check`, token check, deny-list
