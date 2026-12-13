# Plan: spec 109 (TASK-109)

- **D1.** Ports: `packages/core/src/ports/backup-source.ts` (`jobs?`, `listJobs?`) and
  `packages/core/src/ports/hypervisor.ts` (`backupJobs?`, `listBackupJobs?`); contract cases.
- **D2.** `packages/hypervisor-proxmox/src/backups.ts` (or `backup-jobs.ts`): R3; fixture routes.
- **D3.** `packages/hypervisor-fake`: R6. `packages/backup-hypervisor`: `listJobs` maps vmids to
  subjects, honours the deadline like `listBackups`.
- **D4.** `packages/core/src/app/backups.ts`: job reads and the flag (R4).
- **D5.** `packages/contracts/src/backups.ts`: flag and `jobs` on the subject view; coverage
  (`packages/core/src/app/coverage.ts` BACKED_UP_FLAGS).
- **D6.** Web: backups report, VM Backups tab, flag icon and label (find where flags map to
  icons and labels).
- **D7.** ADR-0092; docs.
