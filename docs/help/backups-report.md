---

name: backups-report
title: Backups report
description: The Backups report under Estate: which subjects should have a backup, how fresh and verified each one is, and where restore proof lives.
kind: page
page: /estate/reports/backups
related: [run-a-restore-drill, vm-page, settings]
---

# Backups report

The Backups report lists every subject that should have a backup: VMs, declared services and
backups found at a source. Its columns are "Subject", "Kind", "Last backup", "Verification",
"Size", "Flags" and "Restore proof".

## Check that a VM is backed up

Find the VM in the report. "Last backup" and "Verification" say how fresh and how checked the
backup is. Choose "Clear filter" to remove a filter. The VM's own Backups tab shows the same for
one VM ([[vm-page]]).

## Back up a VM now

On the VM page choose "Back up now". See [[vm-page#Back up a VM now]].

## Prove a restore works

"Restore proof" shows whether a backup was ever restored for real. To get one, run a drill:
[[run-a-restore-drill]]. To record a restore you did by hand, open the subject's Backups tab and
choose "Record a restore you did by hand". The proof shows inside the backup it proved.

## Leave a disk out of backups

A disk passed through from the host cannot be backed up. List it under "Skipped disks" on the Sources tab of
[[settings#Skip a disk in backups]] so backup plans leave it out and say so.
