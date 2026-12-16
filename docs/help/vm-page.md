---

name: vm-page
title: VM page
description: One VM's page and its tabs: Overview, Backups, Snapshots, Resources, Health, Changes, Logs, Console and Docs, and what each action does.
kind: page
page: /estate/vms/:vmid
related: [start-shut-down-or-reboot-a-vm, take-a-snapshot, run-a-restore-drill, plans-and-approval]
---

# VM page

A VM page shows five tabs: Overview, Backups, Snapshots, Changes and Health. A **More** menu at the
end of the row holds Resources, Logs and Docs; when you are on one of them the button reads
"More: Logs" and is underlined. A tab appears only when it has something to show, for example Logs
only when a log store is set up. A small dot on a tab (or on More) means something there needs
attention. Every tab keeps its own address, so a link to the Logs tab opens Logs. On a narrow screen
the tabs are one "Section" menu with the same tabs, More ones after a line.

## Start, shut down or reboot

On the Overview tab choose "Start", "Shut down" or "Reboot". See
[[start-shut-down-or-reboot-a-vm]].

## Back up a VM now

Choose "Back up now". This creates a plan to back the VM up to a backup storage. Approve and apply
it from the plan page ([[approve-a-plan]]).

## Snapshots

The Snapshots tab takes, rolls back and deletes snapshots. See [[take-a-snapshot]].

## Safety snapshots

The "Safety snapshots" card lists snapshots infra-plane took before risky changes. Choose "Plan
clean-up" to propose deleting old ones.

## Backups and drills

The Backups tab shows how fresh and how checked the VM's backups are, and has a "Drills" section.
See [[run-a-restore-drill]] and [[backups-report]].

## Open a console

Open the Console tab and choose "Open a console". You get the keyboard, mouse and screen of the
VM. Choose "Close console" when done. The console is not available while the VM is stopped.

## Have an agent check the VM

Choose "Check this VM" in the Agent card. The agent reads the VM's state, snapshots, backups and
recent timeline and reports. If a change is needed it proposes a plan for you to approve.

## See what changed

The Changes tab shows the [[timeline]] filtered to this VM.
