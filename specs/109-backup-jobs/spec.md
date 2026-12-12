# Spec 109: Backup coverage from scheduled backup jobs (TASK-109)

**Status:** ready · **Task:** TASK-109 · **ADR:** ADR-0092 · **Operator pick (2026-12-12 20:51Z):**
"Backup-source port, jobs capability"

## Why

Coverage is inferred from backup files and failed runs (spec 030, TASK-39), so a VM that no
scheduled job covers is only flagged after it misses a backup, or never when it has an old one.
Proxmox lists its scheduled backup jobs (`GET /cluster/backup`) and the guests no job covers
(`GET /cluster/backup-info/not-backed-up`).

## User stories

1. **See the schedule (P1).** The backups report and each VM's Backups tab show which scheduled
   job covers the VM: job id, schedule, target storage, retention, enabled.
2. **Catch the gap early (P1).** A VM backup subject that no enabled job covers carries a new flag
   `unscheduled` (label "Not scheduled"), which counts in the coverage matrix's Backed up column
   and wherever backup flags raise Inbox items, before its first missed backup.
3. **Sources without jobs stay quiet (P2).** A backup source that cannot report jobs adds no flag
   and no column; the report says schedules are not known for that source.

## Requirements

- **R1. Backup-source port.** Optional capability `jobs: boolean` and `listJobs(deadline)`
  returning `{ jobs: BackupJob[], uncovered: SubjectKey[] }`. `BackupJob`: `id`, `enabled`,
  `schedule` (the source's text, e.g. a calendar event), `storage` (or null), `retention` (text,
  e.g. "keep-daily=7, keep-weekly=4", or null), `subjects` (resolved `vm:<id>` keys it covers),
  `selection` (`all` | `list` | `pool` | `other`, for display).
- **R2. Hypervisor port.** Optional capability `backupJobs` and `listBackupJobs()` with the same
  shape in hypervisor terms (vmids). The generic `backup-hypervisor` source serves R1 through it.
- **R3. Proxmox.** `GET /cluster/backup`: resolve each job's selection (`all=1` minus `exclude`;
  `vmid` list; `pool` through `GET /pools/{pool}`; a `node` limit keeps only that node's VMs);
  retention from `prune-backups` (or legacy `maxfiles`); `uncovered` from
  `/cluster/backup-info/not-backed-up` (qemu guests only). Rights: `Sys.Audit` on `/` and
  `Pool.Audit`; the doc says so.
- **R4. Backup service.** Reads jobs on its refresh interval when a source has `jobs`; a failed
  jobs read keeps the last known jobs and does not drop backups. A VM subject gets `unscheduled`
  when it is in `uncovered`, or no enabled job lists it; a disabled job does not cover. Service
  subjects never get the flag.
- **R5. Contracts and views.** `BACKUP_FLAGS` gains `unscheduled`; the subject view gains `jobs`
  (the covering jobs, display fields only). Coverage counts it in the Backed up column. Backups
  report and VM Backups tab show a Schedule cell or line; the flag has an icon and label like the
  other flags.
- **R6. Fake.** The fake hypervisor has two jobs and one VM no job covers, so the demo shows the
  flag.
- **R7. Docs.** The backups doc (`docs/backups.md`) explains schedules, the flag, the rights.

## Success criteria

- **SC1.** Proxmox adapter tests against the PVE fixture server: all-with-exclude, list, pool and
  node-limited jobs resolve; retention text; uncovered from the API.
- **SC2.** Backup service tests: uncovered VM flagged; VM only in a disabled job flagged; covered VM
  not flagged; a source without `jobs` adds nothing; a failed jobs read keeps the last jobs.
- **SC3.** Coverage test: `unscheduled` turns the Backed up cell bad.
- **SC4.** Web test or e2e: the demo VM without a job shows "Not scheduled" and covered VMs show
  their schedule.

## Out of scope

Creating or editing backup jobs (a write; a later card through the gate), next-run time
computation, and LXC guests.
