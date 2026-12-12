# Tasks: Dependency map and blast radius (spec 055, TASK-47)

**Input**: `spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/surfaces.md`,
`quickstart.md`. **Tests**: required, written first and run red.

## Dispatch rules (every phase)

- Work only in the named worktree. Read plan, research, data model and contract first; do not
  change them; record deviations in `deviations.md` (create it if absent, D1 onward).
- Commit per task as `TASK-47 T0NN: …`, a blank line, then the trailers you are given. Never push,
  rebase, stash, or run backlog commands.
- No e2e locally. Never contact any real host. Placeholders only; no `vm-1NN` strings. Full check
  (`--continue`, only store-postgres may fail) before finishing; revert the token-check report.
  Tick tasks here.

## Phase 1: Contracts

- [x] T001 packages/contracts/src/dependencies.ts (relation, edge, graph, blast radius) with registry error codes `dependencies.bad_entity`, `dependencies.not_found`; tests
- [x] T002 [P] `dependsOn` on catalog fields (R6) and optional `blastRadius` on the plan schemas; catalog contract suite gains a `dependsOn` round-trip case; tests

## Phase 2: Core

- [x] T003 Dependency sources (hypervisor, runtime, catalog) and the graph builder per R2, with `missing` on a failed source; fixture-graph tests (shared volume, shared network, declared cycle, no runtime)
- [x] T004 Blast radius per FR-003, FR-004 and R4 (effects table, 200 cap, untouched count); tests
- [x] T005 `plan_change` stores `blastRadius` for VM and workload plans (R3); old plans unaffected; tests
- [x] T006 Operations `get_dependencies`, `get_blast_radius` (read; offered with the hypervisor); golden tool lists and tool-set counts; tests

## Phase 3: Adapters, server, API

- [x] T007 catalog-file and catalog-akashic store `dependsOn`; demo catalog declares one link; runtime-fake demo has two stacks sharing a volume and a network (keep existing e2e counts true or update them); tests
- [x] T008 Server wiring; routes per contract; tests

## Phase 3b: Config (operator amendment 2026-12-12)

- [x] T008a `IP_DEPENDENCY_SOURCES` per FR-014 (config schema, startup error naming the doc, wiring filters sources); tests

## Phase 4: Web, plans and tabs

- [x] T009 `BlastRadiusList` (additions §4.6) on the plan page and in the plan block (collapsed after five); gallery entry; tests
- [x] T010 Dependencies tab on stack and service (entity-tabs, nested routes, hidden without edges); tests
- [x] T011 "Depends on" rows on the service edit form (self-reference refused, unknown service kept); tests

## Phase 5: Web, map

- [x] T012 `/estate/map` per US4 and R5 (columns, lines, selection highlights the blast radius, keyboard, narrow fallback); sections link; `handle.view`; `estate.map` assist profile; tests

## Phase 6: E2E and docs

- [x] T013 e2e/dependencies.spec.ts (quickstart 1 to 4; sign in with returnTo at the target page)
- [x] T014 docs per FR-015: `docs/dependencies.md` (one section per source: reads, config key, example, verify), service catalog `dependsOn` in `docs/service-catalog.md`, README
