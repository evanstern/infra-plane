# Implementation Plan: Service and archive restore drills

**Spec**: [spec.md](spec.md). Task TASK-106, spec 082.

## Where the code goes

- `packages/core/src/ports/drill-target.ts`: `DrillSourceKind` gains `archive`; `DrillBackup`
  becomes a union (hypervisor VM backup, or archive: service, file name, size, sha256).
- `packages/core`: drill wiring holds adapters by source kind; the `drill.run` gate family picks
  the adapter from the subject; archive choice, refusals and fingerprint (D5); preview wording
  (D6); propose job and inbox action for service subjects (D7).
- `packages/core/src/app/drills/unpack.ts`: the format driver registry (D3): tool, list command,
  entry check, unpack command. Adapters call it.
- `packages/drill-archive-ssh` (new): uses the `host-ssh` client and host access records (the new
  `drill` account); recorded-command fixtures and the local SSH test server used by `host-ssh`.
- `packages/drill-archive-fake` (new).
- Host access: the `drill` account in the hosts-file schema, the host access record and Settings
  (same shape and editing as `patch`).
- `apps/server`: config (`IP_DRILL_ARCHIVE`, `IP_DRILL_ARCHIVE_HOST`, `IP_DRILL_ARCHIVE_BASE`,
  `IP_DRILL_ARCHIVE_MAX_GB`), startup refusals, demo compose and declarations.
- `apps/web`: the Drills section on the service Backups view (reuse the VM component), Settings
  host access drill account fields.
- `scripts/check-boundaries.mjs`: add the two adapter packages.
- Docs: ADR-0047, the index row, `docs/restore-drills.md`, `docs/host-hygiene.md` (the `drill`
  key), `docs/deploy.md` rows.

## Tests

Port contract tests for both new adapters; unpack driver tests (each format, refused entries);
SSH command-sequence fixtures and guarded remove; gate tests for service subjects (pass, failed
check, refused entry, drift, space, leftover); config refusals; web tests; `e2e/drills.spec.ts`
extended with a service drill in the demo.
