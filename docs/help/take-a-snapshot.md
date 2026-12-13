---
name: take-a-snapshot
title: Take, roll back or delete a snapshot
description: How to take a snapshot of a VM from its Snapshots tab, and how a rollback or delete is planned and acknowledged.
kind: task
page: /estate/vms/:vmid/:tab
related:
  - vm-page
  - approve-a-destructive-plan
  - approve-a-plan
---

# Take, roll back or delete a snapshot

## Take a snapshot

1. Open the VM's Snapshots tab ([[vm-page]]).
2. Under "New snapshot" fill in "Name" (lowercase letters, digits, - and _, starting with a
   letter) and optionally "Description".
3. Tick "Include memory" if you want it.
4. Choose "Take snapshot". This creates a plan: approve and apply it ([[approve-a-plan]]).

## Roll back or delete

The tab lists snapshots with "Roll back" and "Delete". Both create plans. A rollback or delete is
destructive, so you must acknowledge the loss before you can approve:
[[approve-a-destructive-plan]].
