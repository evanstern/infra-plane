# Tasks: Patch a VM through a gated plan

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-104, spec 063.
Commit as `TASK-104 T0xx: <summary>`. Tests first.

## Phase 1: Port, adapters, family

- [x] T001 Tests: host-actions contract; fake fixtures; SSH patch adapter (fixed script only, apt and dnf outputs: success, partial failure, reboot required; host key mismatch; missing key); config `patch` entries; `host.patch` plan (pending set, refused with none, drift, risky guard adds snapshot on VMs, refused on nodes), re-collect step, reboot hand-off in the outcome; agents cannot approve
- [x] T002 Build: port, adapters, patch script, config, family, RISKY_ACTIONS entry, plan_change description and goldens, ADR-0042, docs

## Phase 2: Web

- [x] T003 Web tests, then build: hygiene section actions, not-set-up state, inbox secondary action, plan card package list and reboot hand-off
- [x] T004 e2e (not run locally)
- [ ] T005 Screenshots into `specs/063-vm-patching/screens/`
- [ ] T006 `pnpm check` and record totals
