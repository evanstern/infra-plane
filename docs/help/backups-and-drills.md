---

title: Backups and restore drills
page: /estate/reports/backups
---

# Backups and restore drills

The Backups report lists every subject that should have a backup: VMs, declared services and
backups found at a source. Its columns are "Subject", "Kind", "Last backup", "Verification",
"Size", "Flags" and "Restore proof".

## Check that a VM is backed up

Open the Backups report and find the VM. "Last backup" and "Verification" say how fresh and how
checked the backup is. Choose "Clear filter" to remove a filter. The VM's own Backups tab shows the
same for one VM.

## Back up a VM now

On the VM page choose "Back up now". See the VM pages guide.

## Prove a restore works

A restore proof shows that a backup can really be restored. On the Backups tab of a VM or service,
the "Drills" section has "Plan a drill". Choose it, review the plan, approve and apply it. The drill
restores the backup to a scratch place, runs the declared "Checks", and tears it down. The latest
drill and its outcome show in the section. Choose "Open the drill plan" to see it.

## When a drill leaves something behind

If the tear-down did not finish, the Drills section says "The tear-down did not finish" and an
Inbox item names what is left to remove.

## Leave a disk out of backups

A disk passed through from the host cannot be backed up. List it under "Skipped disks" in Settings
so backup plans leave it out and say so.
