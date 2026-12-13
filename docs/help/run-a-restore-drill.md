---
name: run-a-restore-drill
title: Run a restore drill
description: How to prove a backup can be restored: plan a drill from the Backups tab of a VM or service, approve it and read the outcome.
kind: task
page: /estate/vms/:vmid/:tab
related:
  - backups-report
  - approve-a-plan
  - vm-page
---

# Run a restore drill

A restore proof shows that a backup can really be restored. It comes from a drill.

## Steps

1. Open the Backups tab of a VM or service ([[vm-page]]) and find the "Drills" section.
2. Choose "Plan a drill".
3. Review the plan, approve it and apply it ([[approve-a-plan]]).

The drill restores the backup to a scratch place, runs the declared "Checks", and tears it down.
The latest drill and its outcome show in the section. Choose "Open the drill plan" to see it. The
result shows in the "Restore proof" column of the [[backups-report]].

## When a drill leaves something behind

If the tear-down did not finish, the Drills section says "The tear-down did not finish" and an
Inbox item ([[inbox]]) names what is left to remove.
