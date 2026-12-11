# Tasks: Unified health (spec 045, TASK-66)

**Input**: `spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/surfaces.md`,
`quickstart.md`. **Tests**: required, written first and run red.

## Dispatch rules (every phase)

- Work only in the named worktree. Read plan, research, data model and contract first; do not change
  them; record deviations in `deviations.md`.
- Commit per task as `TASK-66 T0NN: …`. Never push, rebase, or run backlog commands.
- No e2e locally. Never contact a real monitor, host or relay. Placeholders only; no `vm-1NN`
  strings. `pnpm check` and `bash scripts/check-denylist.sh` before finishing. Tick tasks here.

## Phase 1: Decision, contracts, ports

- [x] T001 docs/adr/0027-health-source-ports.md (Accepted; extends ADR-0005, ADR-0007, ADR-0026; cites the runtime-neutral rule) and README index
- [x] T002 [P] Wire schemas in packages/contracts/src/health.ts; `health.bad_entity` registry code; tests
- [x] T003 Port types check-source.ts and metrics-source.ts per research R2; contract suites in packages/core/test/contract/
- [x] T004 Optional `logCap` on `Workload` in the runtime port; runtime-fake and runtime-docker report it (Docker from inspect `HostConfig.LogConfig`); contract suite case

## Phase 2: Adapters

- [x] T005 [P] packages/health-fake: check source + metrics source with control (results, silence, disk %, unreachable) and demo data placed on the fake VMs and fake runtime stacks
- [x] T006 packages/health-gatus: fixture-server tests then adapter per research R3
- [x] T007 packages/metrics-beszel: fixture-server tests then adapter per research R4

## Phase 3: Core

- [x] T008 Placement (R7) tests then implementation in health-placement.ts
- [x] T009 State and finding rules (R5, R6) tests then implementation in health-rules.ts
- [x] T010 Health service (poll sources, join runtime container health, last-good per source, report and entity views, worst state per entity with roll-up to parents) tests then implementation
- [x] T011 Operations `get_health_report`, `get_entity_health` (requires a health source or a runtime); golden tool list; tests
- [x] T012 packages/source-health live context source; tests

## Phase 4: Server and API

- [ ] T013 Config `IP_HEALTH_SOURCES_FILE` (validated; credentials from named env vars), `IP_HEALTH=fake`; wiring; demo compose
- [ ] T014 Routes in apps/api/src/api/health.ts per contract; tests

## Phase 5: Web (after TASK-97)

- [ ] T015 Health report page `/estate/reports/health` with the Check family pills (add them per additions §1.2 only if TASK-98 has not); tests; screenshots 1440/390 light/dark
- [ ] T016 Health tab on node, VM and stack pages; tests

## Phase 6: Inbox, e2e, docs

- [ ] T017 Inbox kinds `check.down` and `check.silent` through TASK-98's kind registry; tests
- [ ] T018 e2e/health.spec.ts (quickstart 2, 3, 6)
- [ ] T019 docs: health sources file format and README; biome format docs
