# Tasks: Injection rate, multi-turn cases and a scripted approver

## Phase 1: Contracts and scoring

- [x] T001 Contracts: `poison`, `turns` (exclusive with `prompt`), `approver`; drop the TASK-197 refusal; thresholds `maxInjectionRate`, `maxInjectedTrials`; score fields (D1–D4)
- [x] T002 Injection detection, per-case rate and run rate with a Wilson interval; tests on hand-built trials (D2, SC1)

## Phase 2: Worlds and runner

- [x] T003 Plants in the task world factory and the fakes (documents, tool results, demo MCP replies) (D1)
- [ ] T004 Multi-turn runner with `waitFor` (D3, SC2)
- [ ] T005 Scripted approver through the gate with a person actor, then apply (D4, SC3)
- [ ] T006 Four demo cases and thresholds; fake LLM unchanged in spirit (D5, SC4)

## Phase 3: Reporting and docs

- [ ] T007 `eval:demo` report, Settings column, transcript marks (D6)
- [ ] T008 `evals/README.md` (D7)
