---

name: run-a-restore-drill
title: Run a restore drill
description: How to prove a backup can be restored: plan a drill from the Backups tab of a VM or service, approve it and read the outcome.
kind: task
page: /estate/vms/:vmid/:tab
related: [backups-report, approve-a-plan, vm-page]
---

# Run a restore drill

A restore proof shows that a backup can really be restored. It comes from a drill.

## Steps

1. Open the Backups tab of a VM or service ([[vm-page]]).
2. Choose "Run a restore drill", next to the sentence at the top. The button shows only where
   drills are configured; where they are not, the tab says so in one line at the bottom.
3. Review the plan, approve it and apply it ([[approve-a-plan]]).

The drill restores the backup to a scratch place, runs the declared checks, and tears it down.
Choose "What a drill checks" at the bottom of the tab to see the checks and the latest drill with
its outcome. Choose "Open the drill plan" there to see the plan. The result shows inside the backup
it proved: that backup in the list is marked "restore proved", and opening it shows the proof.

## When a drill leaves something behind

If the tear-down did not finish, "What a drill checks" says "The tear-down did not finish" and an
Inbox item ([[inbox]]) names what is left to remove.
