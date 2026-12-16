# Declutter, phase 4, design round 1: an Estate entity page, drawn on the VM

Task: TASK-158. Phases 1 to 3 are decided (`docs/decisions/task-158-declutter-*.md`).

## What is true today

The Estate's entity pages (node, VM, stack, service, share, engine) share one frame: breadcrumb,
name, pills, actions, tabs. This round draws the VM page, the one the live test of 2026-12-16
walked, and its Backups tab, where the operator could not tell which backup a drill would use.

- **The head** (`apps/web/app/routes/estate.vms.$vmid.tsx`): the name, the VMID, the state, a lock
  pill even when nothing is locked, and six buttons: Explain, Console, Start, Shut down, Reboot,
  Back up.
- **Up to eight tabs**, all of one weight: Overview, Snapshots, Resources, Health, Changes, Logs,
  Docs, Backups. Nothing on a tab says whether it holds something that needs attention.
- **Overview** (`estate.vms.$vmid._index.tsx`): a State card that repeats the state and the lock
  and adds CPU, memory, disk and uptime; the disk chart; a "Check this VM" card; the stacks table,
  whose Host column repeats the VM.
- **Backups** (`apps/web/app/components/backup-subject.tsx`, `backups/drills-section.tsx`): the
  subject key; the schedule as a job id; Recent backups, six columns; Restore proofs, six columns,
  naming the backup by its file name; the form to record a proof, always open, six fields; then
  Drills, with the last drill's checks and the declared checks.

The separate faults found on these pages in the live test (pools reading "0 shares", volume states
"unknown", the Snippet column) are carded as bugs on main and are not part of this round.

## What this round draws

One design, by the rules already settled. Both tabs change as a whole, so each is drawn twice,
whole, with the estate tree beside it: **as proposed** and **as it is today**.

- **The head is a brief.** The name and the state; one sentence (where it runs, how long, its last
  backup and restore proof); CPU, memory and disk as three lines with a small bar. The VMID, the
  uptime and the lock are one click away; a lock shows in the head only when there is one.
- **Two controls in place of six buttons**: Console, and an Actions menu with Shut down, Reboot,
  Back up now, Check this VM and Explain this VM.
- **"Needs you"**, when something on this VM does: the same items the Inbox holds for it.
- **Five tabs and a More menu**: Overview, Backups, Snapshots, Changes, Health; Resources, Logs
  and Docs under More. A tab carries a dot only when something in it needs attention.
- **Overview**: what runs here, one line each; the disk as one line that opens to its chart. The
  State card and the "Check this VM" card go, their content being in the head and the menu.
- **Backups**: one sentence that says whether it is backed up, when the last backup was, and when a
  restore was last proved. Two buttons: Run a restore drill, Back up now. Then one list: a backup
  is its time and size and opens to where it is stored, its file name and its restore proof. What
  a drill checks, the schedule's details and the form to record a proof by hand open on click.

The same shape is meant for the node, stack, service and share pages: a brief, "Needs you", fewer
tabs, one-line rows. They are drawn in the next round of this phase once this one is settled.

## Questions for the operator

- **Q1.** Console and an Actions menu in place of six buttons? (Recommended: yes. Every action is
  still a plan at the gate. The other way keeps Shut down and Reboot as buttons.)
- **Q2.** Five tabs and a More menu, with a dot only where something needs attention?
  (Recommended: yes. Which five is a per-kind list; for a VM: Overview, Backups, Snapshots,
  Changes, Health.)
- **Q3.** One list of backups, each opening to its restore proof, in place of the two tables?
  (Recommended: yes. A proof belongs to the backup it proved.)
- **Q4.** Is "Run a restore drill" the main button of the Backups tab, ahead of "Back up now"?
  (Recommended: yes. Backups run on a schedule; a drill is what the operator comes here to start.)
