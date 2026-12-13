# Plan: spec 107 (TASK-127)

- **D1.** `packages/contracts/src/plans.ts`: `BackupCompress = "zstd" | "gzip" | "lzo" | "none"` (zod enum,
  exported); `vm.backup` params gain `compress`.
- **D2.** `packages/core/src/ports/hypervisor.ts`: the `vm.backup` change gains `compress`. Fake and
  Proxmox (`packages/hypervisor-proxmox/src/backups.ts` `backup()`) honour it; Proxmox maps `none`
  to `0`.
- **D3.** `packages/core/src/app/gate.ts`: parse `raw.compress`; `finishBackup` resolves
  `param ?? opts.backupCompress ?? "zstd"` into `p`; gate option `backupCompress` from config.
- **D4.** `packages/core/src/app/plan-display.ts` (or wherever the expected result text of a backup
  is built): add the compression phrase.
- **D5.** `apps/server/src/config.ts`: `IP_BACKUP_COMPRESS`; wiring passes it to the gate.
- **D6.** Operation input schema for the backup tool (find where `vm.backup` plan params are
  described to tools/the plan form) gains `compress`; MCP goldens regenerated if the schema text is
  in them.
- **D7.** Docs.
