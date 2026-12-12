# Feature Specification: Backup plan checks

**Feature branch:** `task-134-backup-prechecks` · **Card:** TASK-134 · **Spec:** 079
**Status:** Final. Amends spec 030 (the `vm.backup` precheck).

## Context

The `vm.backup` precheck tests only that the storage is an active backup storage on the VM's node.
Three unsafe plans passed it in production: one without the right to back up the VM, one to a storage
too small for the backup, and one for a VM with a physical disk attached.

Proxmox VE 8.4 answered these reads, made with the app's own token:

| Call | Answer |
| --- | --- |
| `GET /access/permissions?path=/vms/100` | `{"/vms/100":{"VM.Backup":1,"VM.Audit":1}}` |
| `GET /access/permissions?path=/storage/backups` | `{"/storage/backups":{"Datastore.Audit":1,"Datastore.AllocateSpace":1}}` |
| `GET /nodes/<node>/storage?content=backup&enabled=1` | Each row has `type`, `total`, `used` and `avail` in bytes |
| `GET /nodes/<node>/qemu/<vmid>/config` | `"scsi1":"/dev/disk/by-id/ata-EXAMPLE,size=3907018584K"` for a physical disk |

## Design decisions

- **D1. Plan time.** The checks run in the Proxmox adapter's `precheck` for `vm.backup`. The port and
  the gate do not change: a refusal is `precheck-failed` with the reason. The apply step has its
  present drift check, which covers a changed VM configuration.
- **D2. Order.** Locked VM, storage, rights, physical disk, free space. The first refusal is the answer.
- **D3. Rights.** The token needs `VM.Backup` on `/vms/<vmid>` and `Datastore.AllocateSpace` on
  `/storage/<storage>`. A privilege counts only when the answer holds it with a truthy value. An empty
  answer means no right. The reason names every missing privilege with its path, and says that an
  administrator must grant it. The app never grants a right.
- **D4. Included disks.** A disk is a configuration key `scsiN`, `virtioN`, `sataN`, `ideN`,
  `efidisk0` or `tpmstate0`. A disk is excluded when it has `media=cdrom`, when it has a false
  `backup` option (`0`, `no`, `off` or `false`), or when its volume is `none`. `unusedN` is not a disk.
  The volume is the first field, or the value of `file=`.
- **D5. Physical disk.** A disk whose volume starts with `/` is a physical disk or a raw path. The
  reason names each such disk key and says that the option `backup=0` on the disk excludes it. The
  reason does not hold the device path, because the path holds a serial number.
- **D6. Space needed.** The need is the sum of the `size=` values of the included disks: the most that
  an uncompressed backup can write. Proxmox sizes use K, M, G and T (powers of 1024), and no suffix
  means bytes. The need is an upper bound, and the reason says so ("up to").
- **D7. Space refusal.** The plan is refused when the need is more than `avail` minus a reserve. The
  reserve is the smaller of 5% of `total` and 10 GiB. The reason gives the need, the free space and the
  storage name, in GiB with one decimal.
- **D8. Unknown is not a refusal.** The space check is skipped when the storage row has no `avail`, or
  when an included disk has no readable size. It is also skipped for a storage of type `pbs`, because
  that storage keeps only changed blocks.
- **D9. Failed reads.** An error from a check's read is thrown as the adapter throws it today. It is
  never turned into "allowed".

## Success criteria

- **SC1** Without `VM.Backup`, the precheck refuses and the reason holds `VM.Backup` and `/vms/<vmid>`.
  The same holds for `Datastore.AllocateSpace` and the storage path.
- **SC2** A VM with an included physical disk is refused and the disk key is named. The same VM with
  `backup=0` on that disk passes, and the disk does not count in the need.
- **SC3** A VM whose disks exceed the free space less the reserve is refused with both sizes. A VM that
  fits exactly passes.
- **SC4** The cases of D8 pass. A failed permission read throws.
- **SC5** No refusal holds a device path.
- **SC6** The present backup tests and the port contract suite pass.
