---

title: VM pages
page: /estate/vms/:vmid
---

# VM pages

A VM page has tabs: Overview, Backups, Snapshots, Resources, Health, Changes, Logs and Docs. A tab
appears only when it has something to show, for example Logs only when a log store is set up.

## Start, shut down or reboot a VM

On the Overview tab choose "Start", "Shut down" or "Reboot". Only the ones that fit the VM's state
are offered: "Start" for a stopped VM, "Shut down" and "Reboot" for a running one. Each one creates
a plan. Review it, choose "Approve", then "Apply". Nothing runs before that.

## Back up a VM now

Choose "Back up now". This creates a plan to back the VM up to a backup storage. Approve and apply
it from the plan page.

## Take a snapshot

Open the Snapshots tab. Under "New snapshot" fill in "Name" (lowercase letters, digits, - and _,
starting with a letter) and optionally "Description", tick "Include memory" if you want it, then
choose "Take snapshot". The tab lists snapshots with "Roll back" and "Delete". Both create plans;
a rollback or delete is destructive, so you must acknowledge the loss before you can approve.

## Safety snapshots

The "Safety snapshots" card lists snapshots infra-plane took before risky changes. Choose "Plan
clean-up" to propose deleting old ones.

## Open a console

Open the Console tab and choose "Open a console". You get the keyboard, mouse and screen of the
VM. Choose "Close console" when done. The console is not available while the VM is stopped.

## Have an agent check the VM

Choose "Check this VM" in the Agent card. The agent reads the VM's state, snapshots, backups and
recent timeline and reports. If a change is needed it proposes a plan for you to approve.

## See what changed

The Changes tab shows the timeline filtered to this VM.
