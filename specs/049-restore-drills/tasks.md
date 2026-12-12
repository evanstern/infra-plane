# Tasks: Restore drills

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-40, spec 049.
Commit each task as `TASK-40 T0xx: <summary>`. Tests first where behaviour changes.

## Phase 1: Port, adapters, config

- [x] T001 Tests: drill-target contracts; `drill-fake` (pass, missing file, no agent, failed teardown); `drill-proxmox` request sequence against recorded fixtures, out-of-range and missing-marker refusals, link-down on every NIC; config parsing and refusals
- [x] T002 Port, `packages/drill-fake`, `packages/drill-proxmox`, config (`IP_DRILL*`, `IP_DRILLS_FILE`), ADR, `docs/restore-drills.md`

## Phase 2: Gate family, proof, job, inbox, operations, API

- [x] T003 Tests: always-run steps in the gate (the VM and workload families unchanged), `drill.run` and `drill.cleanup` plan and apply paths (pass, failed check, failed restore, failed teardown, drift on a pruned backup, pool full), proof author `drill`, `drill.propose` job, `drill.leftover` kind, `backup.unproven` second action, `list_drills`, API
- [x] T004 Build: gate `alwaysRun`, `gate-drill.ts`, proof author, job kind, inbox kinds, operation (MCP golden), API routes, server wiring, demo compose

## Phase 3: Web

- [x] T005 Web tests, then the build: Drills section on the VM Backups tab, "by drill" in the proof list, leftover evidence body, the "Plan a drill" action, not-configured state
- [x] T006 `e2e/drills.spec.ts` (not run locally); gallery count if it changes
- [x] T007 Screenshots into `specs/049-restore-drills/screens/`
- [x] T008 `pnpm check` and record totals

## Totals (T008)

`pnpm check --continue`: 150 of 151 tasks pass; the only failure is `@infra-plane/store-postgres#test`
(no container runtime here, baseline). Web: 58 files, 636 tests. `check-tokens`: 68 state entries
(unchanged; no state or token was added). `e2e/drills.spec.ts` is CI only and not run locally. The
gallery count (68) is unchanged because the gallery did not change.
