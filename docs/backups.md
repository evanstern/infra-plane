# VM backups

A `vm.backup` plan asks the hypervisor to back up one running VM to a backup storage, in snapshot
mode, so the VM keeps running. An operator approves the plan, then the app starts the backup.

## Compression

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
