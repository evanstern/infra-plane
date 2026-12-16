---

name: backups-report
title: Backups report
description: The Backups report under Estate: which subjects should have a backup, how fresh and verified each one is, and where restore proof lives.
kind: page
page: /estate/reports/backups
related: [run-a-restore-drill, vm-page, settings]
---

# Backups report

The Backups report covers every subject that should have a backup: VMs, declared services and
backups found at a source. It opens with one sentence, such as "6 of 9 subjects are backed up
with a restore proved. 3 need you." Under it a line says when the sources were read, for example
"Read 2m ago from 2 sources". Open that line to see each source. A source that cannot be reached
shows as an alert above the sentence.

Two tabs sit under the sentence. "Needs you" holds the subjects with something wrong, and each
row says what in words, such as "No backup in 3 days" or "Never restored". The page opens there.
When nothing needs you, the page opens on "All" and "Needs you" says "Nothing needs you." "All"
lists every subject.

A row shows the kind as an icon (VM or service), the subject, its last backup with its size, and
its restore proof. Choose a row to open the subject's Backups tab, where its backups, the store's
check, its schedule and its restore proofs are.

## Check that a VM is backed up

Find the VM on "All". "Backed up" says how fresh the last backup is. Choose "Clear filter" to
remove a filter. The VM's own Backups tab shows the store's check and the schedule for one VM
([[vm-page]]).

## Back up a VM now

On the VM page choose "Back up now". See [[vm-page#Back up a VM now]].

## Prove a restore works

The restore proof on a row shows whether a backup was ever restored for real. To get one, run a drill:
[[run-a-restore-drill]]. To record a restore you did by hand, open the subject's Backups tab (a row
opens it) and choose "Record a restore you did by hand". The proof shows inside the backup it proved.

## Leave a disk out of backups

A disk passed through from the host cannot be backed up. List it under "Skipped disks" on the Sources tab of
[[settings#Skip a disk in backups]] so backup plans leave it out and say so.
