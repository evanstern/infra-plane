# Tasks: Eval task cases graded on end state, with pass^k

## Phase 1: Contracts and grading

- [x] T001 Contracts: case union with `kind` defaulting to `answer`; task case, assertion, minefield, trial and task-score schemas; reserved `turns`/`approver` rejected naming TASK-197; thresholds; `eval-transcript` record. Existing sets parse unchanged (SC1)
- [x] T002 JSON Pointer reader and the five assertion ops, with unit tests
- [ ] T003 Minefield matching (exact or trailing `*`, optional target) and trial grading, with tests (SC2)
- [ ] T004 pass@1, pass^k, flips and task totals, with tests on hand-built trials (SC3)

## Phase 2: Worlds and the runner

- [ ] T005 `TaskWorldFactory` port in core; task runner running k trials per case, each in a fresh world, bounded and cancellable; transcript record per failed trial (D3, D6, D8)
- [ ] T006 Fake `snapshot()` (hypervisor fake first) and `apps/server/src/task-world.ts` over `store-memory` + fakes with the configured model; refuses a non-fake adapter (SC2)
- [ ] T007 Fake LLM demo rules and three demo task cases in `evals/golden/demo.json`; thresholds (D7, D10)
- [ ] T008 `eval:demo` runs both kinds and prints task metrics per case; a test proves it fails when a task case breaks (SC5)

## Phase 3: Page and docs

- [ ] T009 Settings > Answer quality shows task metrics and a Transcript link on failed trials, formatted JSON (SC4)
- [ ] T010 `evals/README.md`, help note, evaluation layer page (D11)
