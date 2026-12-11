# Tasks: Workload runtime (spec 044, TASK-45)

**Input**: `spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/surfaces.md`,
`quickstart.md`

**Tests**: required. Write each test task first and run it red before its implementation task.

**Organization**: phases follow plan.md. Each phase is one dispatch unit for one fresh implementer.

## Format: `[ID] [P?] [Story] Description`

- **[Story]**: US1 inventory, US2 logs, US3 actions, US4 Q&A.

## Dispatch rules (every phase)

- Work only in the named worktree. Read `plan.md`, `research.md`, `data-model.md` and the contract
  before editing. Do not change them; record a deviation in `deviations.md` and continue.
- Commit per task as `TASK-45 T0NN: …`. Never push, rebase, or run backlog commands.
- Implementers do not run e2e; CI does. Store-postgres tests need Docker and fail locally.
- Never contact a real runtime host or relay (OC-4). Placeholders only (`docker-example-01`,
  `example.internal`, `vm-example-01`). Run `pnpm check` and `bash scripts/check-denylist.sh`.
- Tick each finished task here.

---

## Phase 1: Decision and contracts

- [x] T001 Write docs/adr/0026-workload-runtime-port.md (format in docs/adr/README.md; status Accepted with the operator's OC-4 answer and runtime-neutral rule quoted from spec.md Input; extends ADR-0005, ADR-0007, ADR-0009) and index it in docs/adr/README.md
- [x] T002 [P] Wire schemas in packages/contracts/src/runtime.ts (host state, stack detail, workload, volume, network, log page) and tests; export
- [x] T003 [P] Add `workload.restart` and `workload.stop` to `PLAN_ACTIONS` with params schema; the workload plan-target variant on the wire; the four registry codes appended at the end of their group; tests
- [x] T004 Port types in packages/core/src/ports/workload-runtime.ts exactly as data-model.md; export from the ports index
- [x] T005 The shared port contract suite in packages/core/test/runtime-port-contract.ts (exported for adapter packages, as the backup-source suite is): listing, stack labels, absent capabilities throw Unsupported, logs tail/since, follow ends on abort, restart/stop effects, NotFound, Unreachable mapping

## Phase 2: Adapters

- [x] T006 [P] packages/runtime-fake: adapter + control (stop, start, change image, emit lines, unreachable, drop a capability) + demo data placed on the fake hypervisor's VMs; passes the suite
- [x] T007 packages/runtime-docker tests: a local fixture HTTP server replaying recorded Engine API answers (containers list/inspect, logs multiplexed and TTY, volumes, networks, restart, stop, 403 from the relay → Unsupported/Forbidden, 404 → NotFound, connection refused → Unreachable); runs the suite
- [x] T008 packages/runtime-docker: the adapter (base URL, optional bearer token, optional mTLS; compose-label stacks; frame decoding; 4 KB line cap; only the allowed endpoints are ever called)

## Phase 3: Core

- [x] T009 Tests then implementation: packages/core/src/app/runtime-inventory.ts (poll, last-good per host, readAt, error, change events, stack derivation and summaries)
- [x] T010 Gate refactor into action families: move VM handling behind the family interface with every existing gate test passing unchanged (commit this alone)
- [x] T011 Workload family tests: plan (target, destructive flags), precheck (stop on not-running refused; capability missing refused with `runtime.unsupported`), drift on id/image/counter, synchronous step with one result log line, timeout → unknown, agent cannot approve
- [x] T012 Workload family implementation; plan target union with old records reading as `vm`; nullable top-level vmid for unplaced hosts
- [x] T013 [US4] packages/source-runtime: live context source over the inventory service (chunks per stack with read time), tests

## Phase 4: Server, API, MCP

- [x] T014 Config: `IP_RUNTIME_HOSTS_FILE` (validated; unknown kind and duplicate names refused at startup), `IP_RUNTIME=fake` for the demo; tokens read from the env var each host names; wiring of adapters, inventory, gate family and Q&A source
- [x] T015 API tests then routes in apps/api/src/api/runtime.ts per contracts/surfaces.md (SSE follow ends on disconnect; reads audited; codes)
- [x] T016 MCP tests then tools in apps/mcp/src/tools/runtime.ts; `plan_change` accepts the workload actions (registry operations if TASK-90 merged)
- [x] T017 docs/runtime-relay.md: what the relay allows (research R2), an example compose service for an off-the-shelf socket proxy with placeholders, the hosts file format, and that a real host needs the operator's go-ahead

## Phase 5: Web (after TASK-97 merges)

- [x] T018 [US1] Estate tree stack level with top flags; VM Overview stacks list; tests
- [x] T019 [US1] [US3] Stack page `/estate/stacks/:stack` in the entity frame: workloads, volumes, networks as rows; absent sections when not declared; Restart/Stop "makes a plan" opening the plan; unreachable notice with read time; tests; screenshots at 1440 and 390 px, light and dark
- [x] T020 [US2] Logs tab on the stack (workload filter, tail, search with the 5,000-line note, Follow/Stop); tests

## Phase 6: E2E, timeline, docs

- [x] T021 e2e/runtime.spec.ts: quickstart 2, 4, 5 on the fake runtime
- [ ] T022 Timeline: summary words for the two actions and the `stack:` / `workload:` entity keys (only if TASK-69 has merged; else note it)
- [x] T023 README features; `pnpm exec biome format --write docs/`
