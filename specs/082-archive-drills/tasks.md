# Tasks: Service and archive restore drills

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-106, spec 082.
Commit each task as `TASK-106 T0xx: <summary>`. Tests first where behaviour changes.

## Phase 1: Port, drivers, adapters, gate, config

- [x] T001 Tests: source kind and adapter routing; unpack drivers and entry refusals; `drill-archive-fake`; `drill-archive-ssh` command sequence, guarded remove, space check, hash on arrival; gate paths for service subjects; host access `drill` account; config refusals
- [x] T002 Build: port, routing, unpack drivers, both adapters, gate changes, host access account (file and API), config, demo, boundaries, ADR-0047, docs

## Phase 2: Web and proof

- [x] T003 Web tests, then build: Drills section on the service Backups view, "Plan a drill" on `backup.unproven` for services, Settings host access drill account
- [x] T004 e2e: a service drill in the demo
- [ ] T005 Screenshots into `specs/082-archive-drills/screens/`
- [ ] T006 `pnpm check` and record totals
