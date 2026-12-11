# Tasks: Backup proof (spec 030, TASK-39)

**Input**: `spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/backup-source-port.md`,
`contracts/backup-surfaces.md`, `quickstart.md`

**Tests**: required. The constitution mandates a contract suite per port (Principle II) and gate
tests for every write (Principle III). Write each test task first and run it red before the
implementation task that follows it.

**Organization**: the six phases follow plan.md's implementation phases, not one phase per story.
Each phase is one dispatch unit for one fresh implementer. A story tag marks a task that serves
one story only. Untagged tasks serve several stories.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel with other [P] tasks in the same phase (different files).
- **[Story]**: US1 backup state, US2 gaps, US3 restore proof, US4 back up now, US5 Q&A.

## Dispatch rules (every phase)

- Read `plan.md`, the contracts and `data-model.md` before editing. Do not change them.
- Record a deviation as a note in `specs/030-backup-proof/deviations.md`, then continue.
- Run `pnpm check` before ending the phase. Tick each finished task in this file.
- Commit on `task-39-backup-proof` with a `TASK-39 T0NN:` prefix. Do not push to `main`.
- Use placeholders only (`db`, `cache`, `example.internal`). Run `bash scripts/check-denylist.sh`.

---

## Phase 1: Contracts and ports

**Purpose**: publish every type the later phases build on. Nothing behaves yet; suites fail red.

- [x] T001 [P] Add `"vm.backup"` to `PLAN_ACTIONS` and a `vm.backup` params schema (`storage?`, `mode?: "snapshot"`) in packages/contracts/src/plans.ts
- [x] T002 [P] Create wire schemas `backupStateSchema`, `subjectDetailSchema`, `restoreProofSchema`, `recordProofRequestSchema`, `subjectKeySchema` per data-model.md in packages/contracts/src/backups.ts; re-export from packages/contracts/src/index.ts
- [x] T003 [P] Add wire round-trip tests for the new schemas and the new action in packages/contracts/test/wire.test.ts
- [x] T004 Create the backup-source port (`SubjectKey`, `SourceBackup`, `BackupSourceCapabilities`, `BackupSourcePort`) exactly as contracts/backup-source-port.md in packages/core/src/ports/backup-source.ts; export it from the core ports index
- [x] T005 Extend the hypervisor port with `HypervisorBackup`, `backups: { list, create }` capability, the `vm.backup` `HypervisorAction` variant, `listBackups()` and `backup()` in packages/core/src/ports/hypervisor.ts
- [x] T006 Add `"restore-proof"` to `RecordType` in packages/core/src/ports/record-store.ts, to `REQUIRED` in packages/core/src/app/startup-checks.ts, and to `RECORD_TYPES` in apps/server/src/record-types.ts
- [x] T007 [P] Add `"restore-proof"` to `APPEND_ONLY` in packages/store-memory/src/index.ts and packages/store-postgres/src/index.ts
- [x] T008 [P] Add packages/store-postgres/migrations/0002_restore_proof_append_only.sql with the same update/delete-refusing trigger that 0001_init.sql defines for `audit`
- [x] T009 [P] Add record-store contract cases: `restore-proof` refuses update and delete, in packages/core/test/contract/record-store.contract.ts
- [x] T010 Write the backup-source contract suite `backupSourceContract(name, setup)` with the five cases in contracts/backup-source-port.md in packages/core/test/contract/backup-source.contract.ts; export it from packages/core/test/contract/index.ts
- [x] T011 Add hypervisor contract cases: list backups, start a backup and wait for its task, refuse a backup of a locked VM (skipped when `readOnly`) in packages/core/test/contract/hypervisor.contract.ts. Gate each case on `capabilities().backups` (`list` or `create`); a case skips when its capability is false
- [x] T012 Add compile-only stubs so the build passes: `listBackups` returns `[]`, `backup` throws `Invalid`, capabilities `backups: { list: false, create: false }` in packages/hypervisor-fake/src/fake.ts and packages/hypervisor-proxmox/src/index.ts; add `vm.backup` cases that throw `unsupported` in packages/core/src/app/gate.ts. Add a minimal `vm.backup` label to packages/ui/src/components/ds/plan-card.tsx and packages/ui/src/lib/fixtures.ts. Update every test that enumerates plan actions (packages/contracts/test/wire.test.ts, apps/server/test/plans.test.ts, request-parsing.test.ts, response-contracts.test.ts, core gate tests) to accept the new action

**Checkpoint**: `pnpm check` passes. The backup cases in the hypervisor suite skip, because no adapter reports `backups` yet. The `restore-proof` store cases pass. Phase 2 turns the backup cases on.

---

## Phase 2: Adapters

**Purpose**: make both backup sources and both hypervisor adapters pass their suites.

- [x] T013 Implement fake hypervisor backups in packages/hypervisor-fake/src/fake.ts: seeded backups (one `verification: "failed"`, one failed run, one for a VM not in the inventory), `backup()` via `startTask` appending a backup on finish, `failNext("backup")`, `setBackupsUnreachable(on)`, `backups` capabilities true, `vm.backup` precheck refusing a locked VM and an unknown storage
- [x] T014 Add `POST` and `DELETE /backups/unreachable` to packages/hypervisor-fake/src/control.ts, calling `setBackupsUnreachable`
- [x] T015 First verify each endpoint, field and privilege in research R3 against the Proxmox VE API viewer documentation; record every difference in specs/030-backup-proof/deviations.md before coding. Map a failed `vzdump` task to its vmid from the task's `id` field, or report it with no subject and record that. Then implement Proxmox backups in packages/hypervisor-proxmox/src/backups.ts per research R3: list backup storages per node, list `content=backup` items with `verification.state`, list failed `vzdump` tasks, and start `POST /nodes/{node}/vzdump` returning the UPID; wire it into packages/hypervisor-proxmox/src/index.ts and set `CAPABILITIES.backups`
- [x] T016 Add the `vm.backup` precheck case (locked VM, unknown storage) in packages/hypervisor-proxmox/src/actions.ts, with unit tests against recorded fixture responses in packages/hypervisor-proxmox/test/backups.test.ts. Extend the adapter's harness in packages/hypervisor-proxmox/test/contract.test.ts so the new hypervisor backup cases run against it
- [x] T017 [P] Create the `backup-hypervisor` package (package.json, tsconfig, vitest config copied from packages/source-hypervisor): `createHypervisorBackupSource(hypervisor, { name })` mapping `HypervisorBackup` to `SourceBackup` (`ok`→verified, `failed`→failed, null→unverified; subject `vm:<vmid>`) in packages/backup-hypervisor/src/index.ts; run the suite over the fake in packages/backup-hypervisor/test/contract.test.ts
- [x] T018 [P] Create the `backup-archive` package: `createArchiveBackupSource({ name, root, verifyBytesPerPass, clock })` per research R4 (folder = `service:<name>`, sidecar parse, streamed SHA-256, cache by path+size+mtime, hashing budget leaving `pending`, in-progress detection, read-only opens) in packages/backup-archive/src/index.ts
- [x] T019 [P] Write packages/backup-archive/test/contract.test.ts running the suite over a temp directory with fixtures `verified`, `mismatch`, `noSidecar`, `inProgress`; add unit tests for malformed sidecar, budget exhaustion, a single archive larger than the whole budget (verified in one pass), and cache reuse in packages/backup-archive/test/archive.test.ts

**Checkpoint**: every contract suite passes for every adapter.

---

## Phase 3: Core service and gate

**Purpose**: compute backup state and run the write action. Pure logic is unit-tested first.

- [x] T020 [P] [US2] Write unit tests for subject building (inventory VMs, declared services, `notBackedUp`, `undeclared`, `orphaned`, a VM and a service with the same name) in packages/core/test/backups-subjects.test.ts
- [x] T021 [P] [US1] Write unit tests for flags and their order per research R6 (no backup, restore failed, verification failed, overdue with grace, size drop with fewer than 3 priors ignored, unproven, proof stale) and the size trend in packages/core/test/backups-flags.test.ts
- [x] T022 Implement subjects, flags and size trend as pure functions in packages/core/src/domain/backups.ts until T020 and T021 pass
- [x] T023 [P] [US3] Implement the `RestoreProof` shape and validation (`performedAt` bounds, text limits, redaction with the task-log redactor, `author` object) in packages/core/src/domain/restore-proof.ts with tests in packages/core/test/restore-proof.test.ts
- [x] T024 Write tests for `BackupService` (poll all sources, keep last good backups and mark stale on failure, `subscribe` emits on change, `refreshNow()`, proofs join subjects) in packages/core/test/backup-service.test.ts
- [x] T025 Implement `createBackupService({ sources, inventory, subjectsConfig, store, clock, refreshSec, proofMaxAgeDays })` with `state()`, `subject(key)`, `subscribe()`, `refreshNow()` and `recordProof(actor, key, input)` in packages/core/src/app/backups.ts. `subject(key)` marks each proof whose backup no longer exists at its source as "backup gone" (FR-020). `recordProof` refuses non-operators with `not-operator`, an unknown backup with `bad-input`, and an unreadable source with `unreachable`
- [x] T026 [US4] Write gate tests for `vm.backup`: plan states VM, storage, mode and newest backup size; storage defaults (config, then newest backup's storage, else `precheck-failed`); `unsupported` without `backups.create`; second plan refused while locked; drift on lock after approval; task log captured; `destructive` false; a backup step running past the default 15-minute step deadline still ends `ok` under the backup deadline (research R11); a task log over `TASK_LOG_MAX_LINES` does not change the outcome, in packages/core/test/gate-backup.test.ts
- [x] T027 [US4] Implement `vm.backup` in `prepare`, `supported`, `callStep` and `expectedResult` in packages/core/src/app/gate.ts; add `backupDefaultStorage` and `backupStepDeadlineMs` gate options; `runStep` uses `backupStepDeadlineMs` for `vm.backup` steps
- [x] T028 Add backup views shared by API and MCP (`backupStateJson`, `subjectDetailJson`, `restoreProofJson`, each `satisfies` its contracts view) in packages/core/src/app/surface-views.ts

**Checkpoint**: all core tests pass; the gate accepts `vm.backup` end to end against the fake.

---

## Phase 4: Server wiring and surfaces

**Purpose**: expose the service through config, the API, MCP and Q&A.

- [x] T029 Add `IP_BACKUP_SUBJECTS_FILE`, `IP_BACKUP_ARCHIVE_DIR`, `IP_BACKUP_REFRESH_SEC`, `IP_BACKUP_VERIFY_BYTES`, `IP_BACKUP_PROOF_MAX_AGE_DAYS`, `IP_BACKUP_VM_STORAGE` and `IP_BACKUP_STEP_DEADLINE_MIN` with the data-model.md defaults and ranges, and zod-parse the subjects file per research R5, in apps/server/src/config.ts; tests in apps/server/test/config.test.ts
- [x] T030 Create apps/server/src/backups-wiring.ts building the hypervisor backup source and, when configured, the archive source and the `BackupService`; wire it in apps/server/src/app.ts, index.ts and dev.ts; make `onApplied` also call `backups.refreshNow()`; add the service to `ApiServices` (apps/api/src/env.ts) and `McpServices` (apps/mcp/src/env.ts)
- [x] T031 [US1] Write route tests for `GET /api/backups`, `GET /api/backups/events` and `GET /api/backups/subjects/:key`, including audit entries, in apps/server/test/backups.test.ts
- [x] T032 [US1] Implement those three routes per contracts/backup-surfaces.md in apps/api/src/api/backups.ts; mount at `/backups` in apps/api/src/app.ts
- [x] T033 [US3] Write tests for `POST /api/backups/subjects/:key/proofs`: operator success, non-operator `not-operator` audited, unknown backup `bad-input`; then implement it in apps/api/src/api/backups.ts
- [x] T034 [P] Add `list_backups` and `get_backup_subject` read tools in apps/mcp/src/tools/backups.ts; register them in apps/mcp/src/server.ts; name `vm.backup` in the `plan_change` description in apps/mcp/src/tools/plans.ts; assert no tool records a proof, in apps/server/test/surfaces.test.ts
- [x] T035 [P] [US5] Create the `source-backups` package: `createBackupsSource(backups, { uiBaseUrl, clock })` per contracts/backup-surfaces.md in packages/source-backups/src/index.ts; run the context-source contract suite in packages/source-backups/test/contract.test.ts
- [x] T036 [US5] Register `source-backups` in apps/server/src/qa-wiring.ts after the hypervisor source; add a wiring test in apps/server/test/qa-wiring.test.ts
- [x] T037 Add `vm.backup` and the backup routes to apps/server/test/response-contracts.test.ts and apps/server/test/request-parsing.test.ts

**Checkpoint**: every surface returns contract-valid responses; MCP and API agree.

---

## Phase 5: Web

**Purpose**: the Backups pages and the Back up now button.

- [x] T038 [P] Add presentational components using design-system tokens only: backup row, flag badge, size trend, proof form, in packages/ui/src/components/ds/; add fixtures in packages/ui/src/lib/fixtures.ts and gallery entries
- [x] T039 [P] [US4] Replace the Phase 1 stub with the full `vm.backup` label and summary (VM, storage, mode, last size) to packages/ui/src/components/ds/plan-card.tsx
- [x] T040 [US1] Create apps/web/app/routes/backups.tsx: `clientLoader` via `loadSignedIn`, SSE updates from `/api/backups/events` validated with `backupStateSchema`, flagged subjects first, source status line naming unreachable sources; add the route in apps/web/app/routes.ts and a "Backups" nav link after "Inventory" in apps/web/app/shell.tsx
- [x] T041 [US3] Create apps/web/app/routes/backups.$key.tsx: recent backups, proofs, and the operator-only "Record restore proof" form posting to the proofs route
- [x] T042 [US4] Add "Back up now" to the subject page for VMs and to apps/web/app/components/vm-actions.tsx when `backups.create` is reported; it creates a `vm.backup` plan and opens the plan page
- [x] T043 Add API client functions for the backup routes in apps/web/app/lib/api.ts

**Checkpoint**: `pnpm check` passes, including the tokens and boundaries gates.

---

## Phase 6: Demo, docs and e2e

**Purpose**: the slice runs in the demo stack and is documented.

- [ ] T044 Add placeholder fixture archives under deploy/demo/backups/ (a verified archive, a mismatched sidecar, a missing sidecar, an undeclared folder) and a declared list deploy/demo/backup-subjects.json with three services, one with no folder
- [ ] T045 Mount deploy/demo/backups read-only and set the `IP_BACKUP_*` variables in deploy/compose.demo.yaml; add the optional variables and the read-only mount, commented, to deploy/compose.yaml and deploy/.env.example
- [ ] T046 [P] Document backup sources, the declared-list format, thresholds and the Proxmox token privileges (`Datastore.Audit` on each backup storage, `Sys.Audit` on each node to see failed backup tasks, `VM.Backup` and `Datastore.AllocateSpace` to start one; see deviations.md D1), and that hypervisor verification is reported only by Proxmox Backup Server storages, so other storages show "unverified" in docs/deploy.md; add a slice 3 section to README.md
- [ ] T047 Write e2e/backups.spec.ts covering quickstart.md sections 3–5 against the demo stack
- [ ] T048 Run quickstart.md end to end against the demo stack, in light and dark; record results in specs/030-backup-proof/deviations.md (or "none") and tick this task

- [ ] T049 Show a restore proof's outcome as "passed" or "failed" everywhere, matching the form and `restoreProofSchema`. The proof table and the Backups row badge now say "succeeded" (orchestrator review, 2026-12-10). Fix it in packages/ui/src/components/ds/ and apps/web/app/routes/backups*.tsx, with a test

**Checkpoint**: quickstart passes; e2e passes; denylist clean.

---

## Dependencies & Execution Order

### Phase dependencies

- Phase 1 blocks everything.
- Phase 2 needs Phase 1.
- Phase 3 needs Phase 1. It uses the fake from Phase 2 for the gate tests (T026), so run it after Phase 2.
- Phase 4 needs Phase 3.
- Phase 5 needs Phase 4's API (T032, T033).
- Phase 6 needs Phases 4 and 5.

### Story coverage

| Story | Tasks |
|---|---|
| US1 backup state | T021, T031, T032, T040 (plus shared T002, T022, T025) |
| US2 gaps | T020 (plus shared T022, T044) |
| US3 restore proof | T023, T033, T041 (plus shared T006–T009) |
| US4 back up now | T026, T027, T039, T042 (plus shared T005, T013, T015) |
| US5 Q&A | T035, T036 |

### FR coverage

| FR | Tasks |
|---|---|
| FR-001, FR-002 | T004, T013, T015, T017, T018 |
| FR-003, FR-004, FR-005 | T017, T018, T019 |
| FR-006, FR-007 | T024, T025, T030, T040 |
| FR-008, FR-009, FR-010, FR-011 | T020, T022, T029 |
| FR-012, FR-013, FR-014, FR-015 | T021, T022, T040 |
| FR-016, FR-017, FR-018 | T006–T009, T023, T025, T033, T034, T041 |
| FR-019, FR-020 | T021, T022, T025 |
| FR-021, FR-022, FR-023, FR-024, FR-025 | T026, T027, T042 |
| FR-026 | T026, T042 |
| FR-027, FR-028 | T031–T034, T037 |
| FR-029 | T035, T036 |
| FR-030 | T010 (case 5), T018, T045 |
| FR-031 | T046 |
| FR-032 | T013, T014, T044, T045 |

### Parallel opportunities

- Phase 1: T001, T002, T003, T007, T008, T009 touch different files.
- Phase 2: T017, T018 and T019 run alongside T013–T016.
- Phase 3: T020, T021 and T023 run together.
- Phase 4: T034 and T035 run alongside the API routes.
- One implementer per phase still runs these in one session; [P] marks safe batching.

## Implementation Strategy

- **MVP**: Phases 1–4 deliver US1 and US2 through the API and MCP. They are not mergeable alone:
  Principle V requires the full slice in one PR.
- Dispatch one fresh `sonnet-implementer` per phase. Re-ground each one from the spec dir and
  the branch's commits.
- Record `Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=<id>` on TASK-39 after each
  dispatch.
