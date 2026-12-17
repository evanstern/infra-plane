---

name: vm-page
title: VM page
description: One VM's page and its tabs: Overview, Backups, Snapshots, Resources, Health, Changes, Logs, Console and Docs, and what each action does.
kind: page
page: /estate/vms/:vmid
related: [start-shut-down-or-reboot-a-vm, take-a-snapshot, run-a-restore-drill, plans-and-approval]
---

# VM page

The head of a VM page is a short brief: the name and its state, one sentence about where it runs,
and CPU, memory and disk, each with a small bar. "Details" opens the VMID, the node, the uptime and
the lock; a lock also shows as a pill in the head, only when there is one. Under the head, "Needs
you" lists the VM's open [[inbox]] items and is absent when there are none. The head has two
controls: "Console" and an "Actions" menu that holds "Start" or "Shut down", "Reboot", "Back up
now", "Check this VM" and "Explain this VM".

A VM page shows five tabs: Overview, Backups, Snapshots, Changes and Health. A **More** menu at the
end of the row holds Resources, Logs and Docs; when you are on one of them the button reads
"More: Logs" and is underlined. A tab appears only when it has something to show, for example Logs
only when a log store is set up. A small dot on a tab (or on More) means something there needs
attention. Every tab keeps its own address, so a link to the Logs tab opens Logs. On a narrow screen
the tabs are one "Section" menu with the same tabs, More ones after a line.

## Overview

The Overview tab has two parts. "What runs here" lists the stacks on the VM, one line each: a state
mark, the stack's name (a link to its page), how many of its containers are running in words, and
its top flag if there is one, such as "unhealthy". With none it says "Nothing is known to run on this
VM." "Disk" is one line, for example "38.0 GiB of 64.0 GiB used · grew 7.0 GiB in 30 days"; choose it
to open the disk chart. The growth words are left out when there is too little history. The VM's
state, node, lock, uptime, CPU, memory and disk are in the head and its "Details", so the Overview has
no State card. The Health tab shows a dot when a check on the VM is failing, and the Backups tab when
the VM has a backup flag that needs you.

## Start, shut down or reboot

Open the "Actions" menu in the head and choose "Start", "Shut down" or "Reboot". See
[[start-shut-down-or-reboot-a-vm]].

## Back up a VM now

Open the "Actions" menu and choose "Back up now". This creates a plan to back the VM up to a backup storage. Approve and apply
it from the plan page ([[approve-a-plan]]).

## Snapshots

The Snapshots tab takes, rolls back and deletes snapshots. See [[take-a-snapshot]].

## Safety snapshots

The "Safety snapshots" card lists snapshots infra-plane took before risky changes. Choose "Plan
clean-up" to propose deleting old ones.

## Backups and drills

The Backups tab opens with one sentence: whether the VM is backed up and how often, when the last
backup was and how big, and when a restore was last proved. Beside it are "Run a restore drill" and
"Back up now". Below is one list of backups, newest first; choose a backup to see where it is
stored, its file name, the store's check and its restore proof. "Show older backups" reveals the
rest. At the bottom, "What a drill checks", "The schedule" and "Record a restore you did by hand"
open on a click. See [[run-a-restore-drill]] and [[backups-report]].

## Open a console

Choose "Console" in the head and confirm. You get the keyboard, mouse and screen of the
VM. Choose "Close console" when done. The console is not available while the VM is stopped.

## Have an agent check the VM

Open the "Actions" menu and choose "Check this VM". The agent reads the VM's state, snapshots, backups and
recent timeline and reports. If a change is needed it proposes a plan for you to approve.

## See what changed

The Changes tab shows the [[timeline]] filtered to this VM.
