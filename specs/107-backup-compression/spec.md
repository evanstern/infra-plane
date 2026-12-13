# Spec 107: Compressed VM backups (TASK-127)

**Status:** ready · **Task:** TASK-127 · **Follows:** spec 030 (VM backup), spec 081 (backup prechecks)

## Why

Live test 8 (2026-12-12): the Proxmox adapter starts vzdump with the VM id, storage and mode only,
so Proxmox uses its default, no compression. A VM using 5.0 GiB took 5.0 GiB on the backup storage,
and the first deployment's backup storage is small.

## User stories

1. **Compressed by default (P1).** A backup plan asks the hypervisor for `zstd` compression unless
   configured otherwise.
2. **Choose another mode (P1).** The deployment sets a default mode (`IP_BACKUP_COMPRESS`), and a
   plan can name a mode for one run (`compress` param, from the assistant or the plan form).
3. **See it before approving (P1).** The plan card's expected result names the compression mode.

## Requirements

- **R1.** Compression modes are hypervisor-neutral names: `zstd`, `gzip`, `lzo`, `none`. The
  hypervisor port's `vm.backup` step carries `compress`. The Proxmox adapter sends vzdump
  `compress=<mode>` (`compress=0` for `none`). The fake records the mode on the backup it creates.
- **R2.** `IP_BACKUP_COMPRESS` (optional, one of the four; default `zstd`) sets the default.
  Anything else refuses start-up with a message naming `docs/backups.md`.
- **R3.** The `vm.backup` plan accepts an optional `compress` param (same four values; anything else
  is `bad-input`). The resolved mode (param, else default) is in the plan params, the step, the
  checks and therefore the fingerprint.
- **R4.** The plan's expected result says "compressed with zstd" (or the mode), or "uncompressed"
  for `none`. The size warning of spec 081 keeps its numbers (it compares against the last backup
  size, which is already compressed or not).
- **R5.** The backup tool's input schema and the plan form show `compress` as an optional choice
  with the default named.
- **R6.** `docs/backups.md` (or the backup doc that lists `IP_BACKUP_*`) and `docs/deploy.md` gain
  `IP_BACKUP_COMPRESS`.

## Success criteria

- **SC1.** Proxmox adapter test: the vzdump POST carries `compress=zstd` by default, `compress=0` for
  `none`, and the named mode otherwise.
- **SC2.** Gate tests: default mode in the plan; param overrides; bad value refused; fingerprint
  changes with the mode.
- **SC3.** Plan display test: the expected result names the mode.
- **SC4.** Config test: an unknown `IP_BACKUP_COMPRESS` refuses start-up.

## Out of scope

Compression level or thread count, and backup jobs scheduled in the hypervisor (TASK-109).
