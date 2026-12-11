# Implementation Plan: Backup proof

**Branch**: `task-39-backup-proof` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/030-backup-proof/spec.md`

## Summary

Slice 3 shows, per VM and per declared service, the last backup, its verification, its size
trend, overdue state and restore-proof age, with gaps flagged first. It reads backups through a
new read-only **backup-source port** with two adapters:

- `backup-hypervisor` wraps the hypervisor port, which gains `listBackups()` and `backup()`. The
  Proxmox adapter implements them.
- `backup-archive` reads a read-only archive directory and checks SHA-256 sidecars.

The slice's write action, **back up this VM now**, is a new `vm.backup` plan action in slice 1's
gate, so approval, drift, task-log streaming and audit come unchanged. Restore proofs are a new
append-only record type that operators record through the API. A `source-backups` live context
source makes backup state citable in Q&A. Design decisions are in [research.md](research.md).

## Technical Context

**Language/Version**: TypeScript 7.0 on Node 26, as the rest of the monorepo

**Primary Dependencies**: no new runtime dependency. The archive adapter uses `node:fs` and
`node:crypto`. The Proxmox calls use the adapter's existing dependency-free client.

**Storage**: PostgreSQL 18 through the record-store port; one new record type, `restore-proof`

**Testing**: vitest unit and contract suites per package; Playwright e2e against the demo stack

**Target Platform**: the existing Linux container and Compose deployment (ADR-0014, ADR-0016)

**Project Type**: monorepo web service: `apps/server` composes `apps/api`, `apps/mcp` and
`apps/web` (ADR-0020)

**Performance Goals**: the Backups page renders 20+ subjects within 3 s (SC-001); one refresh
pass hashes at most `IP_BACKUP_VERIFY_BYTES`

**Constraints**: nothing at a backup source is written except by an approved `vm.backup`
(FR-030); no site data in the repo (Principle I)

**Scale/Scope**: one hypervisor, one archive directory, up to 200 subjects, up to 50 backups per
subject

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- [x] **I. No site data:** the declared list and archive path come from deployment configuration.
      Fixtures use placeholder names (`db`, `cache`, `example.internal`).
- [x] **II. Ports and adapters:** a new backup-source port with `capabilities()` and a contract
      suite that both adapters pass. The hypervisor port gains optional backup capabilities; the
      core degrades when they are false. No vendor call in the core.
- [x] **III. Gate writes at the tool:** "back up now" is a `vm.backup` plan through the existing
      gate: plan, operator approval, expiry, drift, apply once, audit. Recording a proof is a
      record write, not an infrastructure change. It is operator-only and audited, as plan
      approval is.
- [x] **IV. Cite or abstain:** backup state reaches Q&A as a live context source, queried in
      place. Nothing is copied; citations and validation are unchanged.
- [x] **V. Vertical slice:** one task (TASK-39), one spec (030), one PR. UI, API, MCP tools, the
      write action, audit, contract tests, e2e and docs all land here.

Post-design re-check: all five still hold. No complexity exceptions.

**ADR impact.** The slice extends four ADRs and changes none:

- ADR-0005: a new port with a contract suite.
- ADR-0007: a new live source.
- ADR-0009: one new action kind.
- ADR-0011: one new record type, owned by the built-in store.

No superseding ADR is needed (research R10).

## Project Structure

### Documentation (this feature)

```text
specs/030-backup-proof/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── backup-source-port.md
│   └── backup-surfaces.md
├── checklists/requirements.md
└── tasks.md            # /speckit-tasks output
```

### Source Code (repository root)

```text
packages/contracts/src/
├── plans.ts                      # PLAN_ACTIONS gains "vm.backup"
├── backups.ts                    # NEW: wire schemas for state, detail, proofs
└── index.ts                      # re-export backups

packages/core/src/
├── ports/backup-source.ts        # NEW: the port
├── ports/hypervisor.ts           # backups capability, listBackups, backup, vm.backup action
├── ports/record-store.ts         # RecordType gains "restore-proof"
├── domain/backups.ts             # NEW: subjects, flags, size trend (pure)
├── domain/restore-proof.ts       # NEW: record shape and validation
├── app/backups.ts                # NEW: BackupService (poll, subscribe, refreshNow, proofs)
├── app/gate.ts                   # vm.backup cases in prepare, supported, callStep, expectedResult
├── app/surface-views.ts          # backup views shared by API and MCP
└── app/startup-checks.ts         # REQUIRED gains restore-proof
packages/core/test/contract/
├── backup-source.contract.ts     # NEW
└── hypervisor.contract.ts        # backup cases

packages/hypervisor-proxmox/src/backups.ts   # NEW: storage content, vzdump tasks, vzdump start
packages/hypervisor-fake/src/fake.ts         # seeded backups, backup(), failNext("backup")
packages/backup-hypervisor/                  # NEW adapter over any HypervisorPort
packages/backup-archive/                     # NEW archive-directory adapter
packages/source-backups/                     # NEW live context source
packages/store-memory/src/index.ts           # APPEND_ONLY gains restore-proof
packages/store-postgres/
├── src/index.ts                             # APPEND_ONLY gains restore-proof
└── migrations/0002_restore_proof_append_only.sql   # NEW trigger

apps/server/src/
├── config.ts                     # IP_BACKUP_* variables
├── record-types.ts               # RECORD_TYPES gains restore-proof
├── backups-wiring.ts             # NEW: build sources and the BackupService
├── qa-wiring.ts                  # register source-backups
└── app.ts / index.ts / dev.ts    # compose; onApplied also refreshes backups
apps/api/src/api/backups.ts       # NEW routes; env.ts gains the service
apps/mcp/src/tools/backups.ts     # NEW tools; plans.ts description; env.ts gains the service
apps/web/app/
├── routes/backups.tsx            # NEW
├── routes/backups.$key.tsx       # NEW
├── routes.ts, shell.tsx          # route and nav entry
└── components/vm-actions.tsx     # Back up now
packages/ui/src/components/ds/    # backup row, flag badge, size trend, proof form; plan-card label

deploy/compose.demo.yaml          # archive fixture mount (read-only), subjects file, IP_BACKUP_*
deploy/demo/backups/              # NEW placeholder fixture archives and sidecars
deploy/compose.yaml, deploy/.env.example   # optional IP_BACKUP_* and the read-only mount
docs/deploy.md                    # sources, declared list, thresholds, Proxmox privileges
README.md                         # slice 3 section
e2e/backups.spec.ts               # NEW
```

**Structure Decision**: one package per adapter, as slices 1 and 2 did. The core owns the port,
the pure flag logic and the service. The apps only wire and present.

## Implementation phases (for tasks.md)

1. **Contracts and ports:** wire schemas, `vm.backup` action, backup-source port, hypervisor
   port extension, `restore-proof` record type with store changes and migration. Contract suites
   written first and failing.
2. **Adapters:** fake hypervisor backups, Proxmox backups, `backup-hypervisor`,
   `backup-archive`. All pass their contract suites.
3. **Core service and gate:** subjects, flags and trend (pure, unit-tested); `BackupService`;
   restore-proof recording; `vm.backup` in the gate.
4. **Server wiring and surfaces:** config, composition, API routes, MCP tools, `source-backups`
   in Q&A.
5. **Web:** Backups page, subject page, proof form, Back up now, nav.
6. **Demo, docs and e2e:** demo fixtures and compose, deploy docs, README, Playwright spec in
   light and dark.

Phases 1–3 are core-heavy and sequential. Phase 5 can start once phase 4's API is in place.

## Complexity Tracking

None. No constitution gate needed an exception.
