# Deviations: spec 107 (TASK-127)

- **D1.** The plan fingerprint (`domain/fingerprint.ts`) captures VM state only, never plan params,
  so it does not change with the mode. The resolved mode is in the plan params, the step and the
  hypervisor call (tested in `gate-backup.test.ts`); that is what SC2's "fingerprint changes with the
  mode" was reached for. The `checks` entry of a backup plan is built from the same params, so it
  carries the mode as well.
- **D2.** The web app has no plan form for backups ("Back up now" is a button), and the plan-display
  module builds no expected-result text (the gate does). So: the expected-result phrase is in
  `gate.ts`; the tool description (`operations/plans.ts`) and `createBackupPlan` (optional
  `compress`) name the choice and the default; the plan card summary line shows the compression.
- **D3.** `docs/backups.md` did not exist; it is created (the start-up error names it) and
  `IP_BACKUP_COMPRESS` is added to `docs/deploy.md`.
- **D4.** `BackupCompress` is defined twice, structurally: a zod enum in contracts and a string union
  in the core port, because the adapters depend on core and not on contracts.
- **D5.** The expected-result phrase and its test (SC3) landed in the T002 commit with the gate
  change, since both are in `gate.ts`.
