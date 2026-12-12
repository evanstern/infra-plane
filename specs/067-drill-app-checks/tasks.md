# Tasks: Restore drills, database and app checks

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-105, spec 067.
Commit each task as `TASK-105 T0xx: <summary>`. Tests first where behaviour changes.

## Phase 1: Port, drivers, adapters, config

- [x] T001 Tests: exec capability contracts; drivers (postgres, mysql, sqlite argv/env/parse; http curl then wget); retry, timeout, required and advisory outcomes; secret resolution and the no-leak grep; Proxmox exec fixtures; config schema and startup refusals
- [x] T002 Build: port changes, `packages/core/src/app/drills` drivers, proof outcome rule, `drill-proxmox` exec, `drill-fake` scripts, contracts, config, demo declarations, `list_drills` golden, ADR-0046, `docs/restore-drills.md`

## Phase 2: Web and proof

- [x] T003 Web tests, then build: declared-checks list, plan preview lines (how each check logs in), proof checks list
- [x] T004 e2e: extend `e2e/drills.spec.ts` for the new checks in the demo
- [x] T005 Screenshots into `specs/067-drill-app-checks/screens/`
- [x] T006 `pnpm check` and record totals

## Totals (T006)

`pnpm check --continue`: 6741 unit tests passed across the packages (web 988, core 2304, contracts
435); the only failure is `packages/llm-fake` log-drafts (10 of 11), the known time-dependent test
fixed on another PR. Lint, boundaries, tokens, build and typecheck pass. e2e against the demo with
real Postgres: 197 passed (whole suite, including `e2e/drills.spec.ts`).
Screenshots (device scale factor 2): `screens/drills-section.png`, `screens/plan-preview.png`,
`screens/proof-checks.png`.
