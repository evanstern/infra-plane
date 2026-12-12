# Tasks: VM console and resource views (spec 062, TASK-65)

**Input**: `spec.md`, `plan.md`, `research.md`, `quickstart.md`. **Tests**: required, written first
and run red.

## Dispatch rules (every phase)

- Work only in the named worktree. Read plan and research first; do not change them; record
  deviations in `deviations.md`.
- Commit per task as `TASK-65 T0NN: …`. Never push, rebase, merge or run backlog commands.
- No e2e locally. Never contact a real Proxmox host or media server. Placeholders only
  (`example.internal`); no real host names or `vm-1NN` strings. Lockfile: never re-resolve; new
  dependencies only through `env -u npm_config_manage_package_manager_versions pnpm add` with
  versions older than the minimumReleaseAge window, and the lockfile diff limited to them.
- Patterns: spec 001/slice-1 hypervisor port and gate (gate-family.ts), spec 044 gate-workload,
  spec 045 wiring, spec 060 gate-storage (a recent change family).

## Phase 1: Decision, contracts, ports, fakes

- [x] T001 docs/adr/0034-vm-console-and-resource-capabilities.md (Accepted; extends ADR-0005, ADR-0009; records R1's evidence and Q-A) and README index
- [x] T002 Contracts: vm-resources wire schemas, `vm.disk.grow` plan action, codes `vm.disk_shrink`, `vm.disk_ceiling`, `console.unavailable`, `console.busy`; tests
- [x] T003 Hypervisor port additions and capabilities; contract suite cases; hypervisor-fake implements all (R6, including a fake RFB websocket)
- [x] T004 Media-server port, contract suite, packages/media-fake

## Phase 2: Real adapters

- [x] T005 hypervisor-proxmox: config, rrddata, resize, console ticket + vncproxy + websocket (R1, R2) against fixture servers
- [x] T006 packages/media-emby against a fixture server (R5)

## Phase 3: Core

- [x] T007 Resource views and right-sizing rules (R3); tests
- [x] T008 Gate family `vm.disk.grow` (preview, shrink and ceiling refusal, apply, task follow, Timeline); tests
- [x] T009 Console session service (one per VM per operator, idle timeout, audit open/close); tests
- [x] T010 Operations `get_vm_resources`, `get_vm_metrics`, `get_rightsizing_hints`, `propose_disk_grow`; golden tool lists; tests

## Phase 4: Server and API

- [ ] T011 Config (console credential env names, media servers, disk ceiling), wiring, demo
- [ ] T012 Routes and the console websocket proxy (R4) with origin and role checks; SC-002 test

## Phase 5: Web, e2e, docs

- [ ] T013 Resources tab (allocation, charts, hints, passthrough, transcodes); tests; screenshots 1440/390 light/dark
- [ ] T014 Console header action and full-size console view (noVNC); Grow disk; tests
- [ ] T015 e2e/vm-resources.spec.ts (quickstart); docs/console.md (console user setup, rights, Vaultwarden) and README
