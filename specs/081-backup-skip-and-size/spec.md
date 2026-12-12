# Feature Specification: Skipped disks, size warning and gentler backups

**Feature branch:** `task-135-backup-skip-list` · **Card:** TASK-135 · **Spec:** 081
**Status:** Final. Builds on spec 079 (backup plan checks). Merge TASK-134 first.

## Context

- Spec 079 refuses a backup of a VM with a physical disk until the disk has `backup=0`. Some disks must
  always be skipped. Nothing in the app records which disks, or why.
- Proxmox lets only `root@pam` change a disk that is attached by a device path. A token cannot get this
  right. The app can check the `backup=0` mark, but it cannot set it.
- A very large backup is sometimes a mistake. The operator asked for a warning above a limit, by default
  200 GB, that a person must override.
- A backup to a slow storage slowed the disk writes of a running VM to more than a minute. Proxmox VE 8
  has *fleecing*: guest writes during a backup go to a local storage first.
  The API accepts fleecing from a token with `Datastore.AllocateSpace` on that storage.
  The API accepts `bwlimit` only from a token with `Sys.Modify` on `/`, which the app must not have.

## Operator answers (2026-12-12)

- The skip list is a check that needs no new right. The mark is set in Proxmox as root.
- The skip list and the root-only step are documented.
- A backup estimated above a configurable limit (default 200 GB) is flagged as potentially too big. The
  user must override the warning.

## Design decisions

### Skip list

- **D1. Entry.** `{vmid, disk, reason}`. `disk` is a disk key as spec 079 D4 defines it. `reason` is
  required, 1 to 200 characters.
- **D2. Layering (ADR-0043).** The file in `IP_BACKUP_SKIP_FILE` is the baseline. App records of the kind
  `backup-skip`, with the id `<vmid>:<disk>`, add an entry or replace the reason. The app can disable a
  file entry but cannot delete it. Each effective entry shows its source.
- **D3. Operations.** `backup_skip_list` is a read and is offered to agents. `backup_skip_set` and
  `backup_skip_remove` are record operations with a preview and an inverse, for the operator only.
- **D4. Check.** A `vm.backup` plan is refused when a listed disk exists on the VM and has no false
  `backup` option. The reason names the disk, the entry's reason and the command of D5. A listed disk that
  the VM does not have is shown on the settings page as "not found", and does not refuse a plan.
- **D5. Command.** The refusal and the settings page show this command, with the VM and disk filled in:
  `qm set <vmid> --<disk> "$(qm config <vmid> | sed -n 's/^<disk>: //p'),backup=0"`.
  It holds no device path, because the path holds a serial number. When the disk already has a true
  `backup` option, the text says to change that option instead and shows no command.
- **D6. Plan page.** A backup plan shows the disks that it includes, with their sizes, and the disks that
  it skips. A skipped disk that is on the list shows the entry's reason. Another shows "marked in Proxmox,
  not on the list". A device path is never shown.

### Size warning

- **D7. Estimate.** The upper bound is the sum of the included disk sizes (spec 079 D6). When the VM has a
  successful backup with a known size, the estimate is the smaller of that size and the upper bound.
  Without one, the estimate is the upper bound. The plan says which one it used. When neither is known,
  there is no estimate and the plan says so.
- **D8. Limit.** `IP_BACKUP_WARN_SIZE_GB`, default 200, in units of 10^9 bytes. `0` turns the warning
  off. The warning is raised when the estimate is more than the limit.
- **D9. Warnings on a plan.** A plan gains an optional `warnings` list of `{code, message}`. The first code
  is `backup.too-big`. The message gives the estimate and the limit. The mechanism is general, and no other
  action uses it yet.
- **D10. Override.** `approve` takes an optional `overrideWarnings` list of codes. The gate refuses an
  approval that does not name every warning of the plan, with the new shared code
  `plan.warning-not-overridden`. A rejection needs no override. The approval record and the audit entry
  hold the overridden codes.
- **D11. Who overrides.** Only the plan page sends an override: a check box per warning, unchecked at
  first, with the approve button disabled until each is checked. An approval through chat is refused when
  the plan has a warning, and points to the plan page. Every other path that approves a plan goes through
  the same gate function, and so is refused too.

### Gentler backups

- **D12. Fleecing.** `IP_BACKUP_FLEECING_STORAGE` names a local storage. When it is set, the adapter sends
  `fleecing=enabled=1,storage=<storage>` with the backup. When it is not set, the request is as today.
- **D13. Fleecing checks.** With fleecing on, the precheck also tests that the storage is active on the
  node and that the token has `Datastore.AllocateSpace` on it. The refusal has the form of spec 079 D3.
- **D14. Speed limit.** The app does not send `bwlimit`. The docs say how an administrator sets `bwlimit`
  in `/etc/vzdump.conf`, and why a slow backup storage can stall a running VM with or without fleecing.

## Success criteria

- **SC1** A listed disk without the mark refuses the plan with the reason and the command. With the mark,
  the plan passes and shows the disk as skipped.
- **SC2** File and app entries merge as D2 says, with the source shown. Writes are audited and undoable.
- **SC3** An estimate above the limit puts `backup.too-big` on the plan. At the limit it does not.
- **SC4** An approval without the override is refused from the plan page, the chat and the API. With it,
  the approval succeeds and the record holds the code.
- **SC5** A plan without warnings is approved as before. Old plan and approval records still parse.
- **SC6** The vzdump request holds the fleecing option only when it is configured.
- **SC7** No response, log or audit entry of this feature holds a device path.
- **SC8** The MCP goldens gain only `backup_skip_list`.
