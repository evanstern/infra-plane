# infra-plane help wiki

How to use the infra-plane app, written for the operator. Every note says where in the app the
thing is done. The notes follow the pages the app serves, and the guides for tasks that take more
than one step. Each note has front matter (`name`, `title`, `description`, `kind`, `page`,
`related`) and links to the notes it mentions with `[[wikilinks]]`.

Start at [[overview]].

## Pages

- [[overview]] — what infra-plane is, how the pages fit together and where to start.
- [[inbox]] — the ranked list of what needs you, and the evidence behind each item.
- [[estate]] — your nodes, VMs, services and reports, and the Estate tree.
- [[vm-page]] — one VM: its tabs, and the actions it offers.
- [[stack-page]] — one stack: its containers, storage and networks, Reconcile and actions.
- [[backups-report]] — every subject that should have a backup, and its restore proof.
- [[plans]] — the list of every change infra-plane has planned.
- [[plan-page]] — one plan: its steps, outcome and trail, and where you approve it.
- [[agents]] — the Runs, Schedules, Runbooks and Reports of the Automation page.
- [[incident-page]] — one incident: a brief, the plan that would fix it, and tabs for what happened, evidence, plans and the postmortem.
- [[timeline]] — what changed, failed and was done, newest first.
- [[secrets]] — the secrets your stacks use: names, sources and ages, never values.
- [[settings]] — your preferences and the configuration you can change from the app.
- [[assistant]] — the assistant panel, the Ask page and the conversation list.
- [[guard]] — what the guard screens, what a flag does, and how a flagged plan is approved.
- [[sandbox-checks]] — what "Checked in a sandbox" on a plan means, and where open sandboxes are listed and closed.

## Tasks

- [[create-a-schedule]] — make a job repeat on a schedule from the Automation page.
- [[approve-a-plan]] — read a plan, approve it and apply it.
- [[approve-a-destructive-plan]] — approve a rollback or a delete, which needs the loss acknowledged.
- [[start-shut-down-or-reboot-a-vm]] — change a VM's power state through a plan.
- [[take-a-snapshot]] — take a snapshot of a VM, then roll back or delete one.
- [[run-a-restore-drill]] — prove a backup restores, with a drill plan.
- [[snooze-or-dismiss-an-inbox-item]] — take an item off the Inbox for a while, or for good.
- [[investigate-an-inbox-item]] — have an agent look into an item and propose a plan.
- [[declare-an-incident]] — open an incident from an Inbox item.
- [[resolve-an-incident]] — resolve an incident and file its postmortem.
- [[add-a-service]] — put a service in the catalogue.
- [[set-up-host-access]] — tell infra-plane how to reach a host for hygiene, patching and drills.
- [[export-audit-spans]] — download the audit log as OpenTelemetry spans, or push it to a collector.
- [[write-a-policy]] — write a Cedar policy for a tool, its arguments or a pass-through tool, and try it log-only.
- [[use-local-models]] — point infra-plane at models you host, pick a model for each job and check the judge.
- [[add-a-wiki]] — let the assistant read another wiki, such as a lab or repository wiki, besides these docs.

## Concepts

- [[plans-and-approval]] — every change is a plan first, and you approve it yourself.
- [[citations-and-sources]] — what an answer's citations are and how they are checked.
- [[effect-classes]] — the marks next to the assistant's tools: what a tool may do.
- [[schedules-vs-agents]] — how a schedule, an agent run and a runbook differ.
- [[delegation]] — have an upstream receive a token for the operator and agent calling it, and see who may call with OAuth.
- [[memory]] — the notes the assistant may remember: why each waits for you, and how to accept, drop, renew and undo.
- [[tool-bundles]] — serve an agent a short named list of tools, find tools by asking, and read the call limits.
- [[weekly-retrospective]] — the weekly look back at the audit log: what it proposes and why you stay in charge.
- [[command-bar]] — the Ctrl or Cmd+K bar: go to, run or ask.
