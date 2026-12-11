# Tasks: Scheduler

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-38, spec 047.
Commit each task as `TASK-38 T0xx: <summary>`. Tests first where behaviour changes.

## Phase 1: Core scheduler

- [x] T001 Tests: cadence math (every/daily/weekly, zones, DST), job registry (refuses change effect)
- [x] T002 `scheduler/cadence.ts`, `scheduler/jobs.ts`, `jobs/sources-check.ts`; record types `schedule`, `schedule-run` (port union, startup-checks, server record-types)
- [x] T003 Tests: service CRUD, claim race (two services, one store), catch-up once, overlap skip, timeout, recovery
- [x] T004 `scheduler/service.ts`, `scheduler/ticker.ts`

## Phase 2: Registry, inbox, timeline, API, wiring

- [x] T005 Tests: operations (effects, previews, inverses, operator-only), `schedule.failed` kind, `schedule-runs` source, API routes
- [x] T006 Operations, inbox kind, timeline source, contracts, API routes, `IP_TIMEZONE`, server wiring (ticker start/stop, recover on start); regenerate MCP golden

## Phase 3: Web

- [x] T007 Web tests: Agents section, row expansion, form validation, delete confirmation, Run now; Inbox evidence body
- [x] T008 `/agents` route and components; Agents available in sections; evidence body
- [x] T009 `e2e/schedules.spec.ts` (not run locally)
- [x] T010 Screenshots: `/agents` at 1440 light and dark, 390, expanded row, form, into `specs/047-scheduler/screens/`
- [x] T011 `pnpm check` and record totals: 90 of 91 tasks pass (core 812, contracts 95, server 318, web 420 tests); only store-postgres#test fails (no Docker)
