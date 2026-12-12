# Tasks: Restore drills, database and app checks

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-105, spec 067.
Commit each task as `TASK-105 T0xx: <summary>`. Tests first where behaviour changes.

## Phase 1: Port, drivers, adapters, config

- [ ] T001 Tests: exec capability contracts; drivers (postgres, mysql, sqlite argv/env/parse; http curl then wget); retry, timeout, required and advisory outcomes; secret resolution and the no-leak grep; Proxmox exec fixtures; config schema and startup refusals
- [ ] T002 Build: port changes, `packages/core/src/app/drills` drivers, proof outcome rule, `drill-proxmox` exec, `drill-fake` scripts, contracts, config, demo declarations, `list_drills` golden, ADR-0046, `docs/restore-drills.md`

## Phase 2: Web and proof

- [ ] T003 Web tests, then build: declared-checks list, plan preview lines (how each check logs in), proof checks list
- [ ] T004 e2e: extend `e2e/drills.spec.ts` for the new checks in the demo
- [ ] T005 Screenshots into `specs/067-drill-app-checks/screens/`
- [ ] T006 `pnpm check` and record totals
