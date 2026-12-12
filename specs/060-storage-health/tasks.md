# Tasks: Storage health (spec 060, TASK-43)

**Input**: `spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/surfaces.md`,
`quickstart.md`. **Tests**: required, written first and run red.

## Dispatch rules (every phase)

- Work only in the named worktree. Read plan, research, data model and contract first; do not change
  them; record deviations in `deviations.md`.
- Commit per task as `TASK-43 T0NN: …`. Never push, rebase, or run backlog commands.
- No e2e locally. Never contact a real NAS, host or SSH server. Placeholders only
  (`example.internal`); no real host names or `vm-1NN` strings. `pnpm check` and
  `bash scripts/check-denylist.sh` before finishing. Tick tasks here.
- Follow the patterns of spec 045 (health: ports, contract suites, fixture servers, wiring) and
  spec 044 (workload runtime: gate family `gate-workload.ts` for a change on a host).

## Phase 1: Decision, contracts, ports

- [x] T001 docs/adr/0032-storage-and-mount-probe-ports.md (Accepted; extends ADR-0005, ADR-0009, ADR-0027; cites decision 3 and the runtime-neutral rule) and README index
- [x] T002 [P] packages/contracts/src/storage.ts (wire, config, codes); entity key `share:<instance>/<share>` in contracts and core domain; check kinds `share`, `volume`; timeline kind `storage.remount`; tests
- [x] T003 Port types storage.ts and mount-probe.ts (R1, R3); contract suites; record type `capacity-sample` in core, startup checks and server record types
- [x] T004 Capacity state family (R7) in packages/ui/src/lib/states.ts; token check

## Phase 2: Adapters

- [x] T005 [P] packages/storage-fake and packages/mount-fake with control (status, use, stale, unreachable, remount outcome) and demo data (two instances, seeded sample history)
- [x] T006 packages/storage-synology: fixture-server tests then adapter (R2)
- [x] T007 packages/mount-ssh: injected-spawn tests then adapter (R4); Dockerfile has openssh-client; docs of the remount script and sudo rule

## Phase 3: Core

- [x] T008 Forecast and Capacity state (R5) tests then implementation
- [x] T009 Samples (sampling loop, VM disk samples from hypervisor + metrics, retention) tests then implementation
- [x] T010 Storage service (instances, last-good, mounts, views, report) and `storage` check source (R6) joined to the health service; tests
- [ ] T011 Gate family `storage.remount` (preview, apply, re-probe, Timeline event); operations `list_storage`, `get_share`, `get_storage_forecast`, `propose_remount`; golden tool list; tests
- [ ] T012 Inbox kind `storage.will-fill`; packages/source-storage; tests

## Phase 4: Server and API

- [ ] T013 Config `IP_STORAGE_FILE`, `IP_STORAGE=fake`; wiring; demo compose; demo control
- [ ] T014 Routes per contract; tests

## Phase 5: Web, e2e, docs

- [ ] T015 Estate tree Shares group; Share page and tabs (entity-tabs registration); tests
- [ ] T016 Storage report; VM Overview disk forecast; inbox evidence chart body; Settings Storage section; tests; screenshots 1440/390 light/dark
- [ ] T017 e2e/storage.spec.ts (quickstart 2 to 6)
- [ ] T018 docs/storage.md (file format, Synology read-only account, SSH probe, remount script and sudo rule) and README; biome format docs
