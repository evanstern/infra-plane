# Backups

infra-plane reads backups from its backup sources: the hypervisor's backup storages and, when
configured, an archive folder (spec 030). Each VM and each declared service is a subject, and a
subject that falls short carries flags (no backup, overdue, verification failed, and so on).

## Scheduled backup jobs (spec 109, ADR-0092)

Coverage also comes from what is **scheduled**, not only from what has run. A backup source that
can report its scheduled jobs says so through the optional `jobs` capability of the backup-source
port: it lists its jobs (id, schedule, target storage, retention, enabled, the VMs each covers)
and the VMs no job covers. The app reads jobs on the same refresh interval as the backups.

- **Schedule display.** The Backups report gets a Schedule column, and each VM's Backups tab a
  Schedule card, naming the job that covers the VM, its schedule text, storage, retention and
  whether it is enabled. When no source reports jobs, the report says schedules are not known and
  shows no column.
- **The `unscheduled` flag (label "Not scheduled").** A VM subject carries it when the source lists
  it as uncovered, or when no enabled job lists it; a disabled job does not cover. It counts in the
  coverage matrix's Backed up column and raises the same Inbox item as an overdue backup
  (`backup.behind`), so a VM left out of every job shows before its first missed backup. Services
  and VMs missing from the inventory never get it, and a source without the capability adds
  nothing.
- **A failed jobs read** keeps the last known jobs and does not drop the backups.
- **Read only.** Creating or editing jobs is not part of this; it would be a gated plan on a
  later card.

### Proxmox VE

The Proxmox adapter reads `GET /cluster/backup` and resolves each job's selection: all guests
minus the job's exclude list, an explicit vmid list, or the members of a pool (`GET /pools/{pool}`).
A job limited to a node covers only the guests on that node. Retention is the job's
`prune-backups` text (or the legacy `maxfiles`, shown as `keep-last=N`). The uncovered guests come
from `GET /cluster/backup-info/not-backed-up`. Only QEMU guests count; containers are out of
scope.

Rights the API token needs for this: `Sys.Audit` on `/` (job list and uncovered guests) and
`Pool.Audit` (a job that selects a pool). Without them the jobs read fails with `Forbidden`; the
backups still show, and the report shows no schedules.

### Demo

The fake hypervisor has two jobs (`demo-nightly` and `demo-weekly`) and one VM no job covers
(`demo-off`), so the demo shows the "Not scheduled" flag.

## VM backup plans

A `vm.backup` plan asks the hypervisor to back up one running VM to a backup storage, in snapshot
mode, so the VM keeps running. An operator approves the plan, then the app starts the backup.

### Compression

A backup is compressed by default. Without compression a VM that uses 5 GiB takes 5 GiB on the backup
storage, which a small storage cannot hold for long.

The modes are named the same for every hypervisor:

| Mode   | Meaning                                         |
| ------ | ----------------------------------------------- |
| `zstd` | Fast and compact. The default.                  |
| `gzip` | Slower, widely readable.                        |
| `lzo`  | Fastest, least compact.                         |
| `none` | No compression: the backup is as big as the VM. |

The mode is chosen in this order:

1. The `compress` param of the plan, for one run (from the assistant's `plan_change` call).
2. `IP_BACKUP_COMPRESS`, the deployment's default (see `docs/deploy.md`).
3. `zstd`.

Any other value is refused: a plan with an unknown `compress` is `bad-input`, and an unknown
`IP_BACKUP_COMPRESS` stops the server at start-up. The plan's expected result says "compressed with
zstd" (or the mode chosen), or "uncompressed" for `none`, so the choice is visible before approval.

The size estimate and the size warning (`IP_BACKUP_WARN_SIZE_GB`) compare against the newest backup's
size on the storage, which is already compressed or not. They do not predict compression.

Compression level and thread count are not set by the app.
