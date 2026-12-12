# Tasks: Snapshot delete and the risky-action snapshot guard

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-64, spec 050.
Commit each task as `TASK-64 T0xx: <summary>`. Tests first where behaviour changes.

## Phase 1: Port, gate, guard, job, operations

- [x] T001 Tests: port contract for delete (fake and Proxmox fixtures), precheck refusals; `snapshot.delete` plan (multi-name, destructive, drift on a missing name, not approvable in chat or by key); `RISKY_ACTIONS` guard (rollback steps unchanged, a test-only risky kind gets the step, no other kind does, refusal without snapshot create); safety fields and keep rule; `snapshots.propose-cleanup` job; config
- [x] T002 Build: port, adapters, contracts, `domain/risk.ts`, guard in `planChange`, VM family delete, safety fields, keep rule, job kind, config, server wiring, goldens, ADR, docs

## Phase 2: Web

- [x] T003 Web tests, then the build: the Snapshots tab with two groups, Delete per row, Plan clean-up, plan links, past-the-rule marker, empty state
- [x] T004 `e2e/snapshots.spec.ts` additions (not run locally)
- [ ] T005 Screenshots into `specs/050-snapshot-guard/screens/`
- [ ] T006 `pnpm check` and record totals
