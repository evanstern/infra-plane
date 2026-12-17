---

name: settings
title: Settings
description: The Settings page in five tabs, General, Access, Sources, Assistant and Alerts and audit, where each section is one line that opens: theme and assistant panel, host access, agent keys, models, wikis, skipped disks, answer quality, expiry windows, notifications and MCP servers.
kind: page
page: /settings
related: [delegation, set-up-host-access, use-local-models, add-a-wiki, export-audit-spans, write-a-policy, tool-bundles, assistant, estate]
---

# Settings

Settings holds your own preferences and the configuration you can change from the app.

## How the page is laid out

One sentence under the title says whether everything is in order, or names the sections that need
attention. Five tabs hold the sections. A tab with a section that needs attention carries a count.
Each section is one line: its name, where it stands in a sentence, and a mark only when something
is wrong or was just checked. Choose the line to open the section; choose it again to close it.
More than one can be open.

| Tab              | Sections                                                                                            |
| ---------------- | --------------------------------------------------------------------------------------------------- |
| General          | Appearance, Realm                                                                                   |
| Access           | People, Host access, Credentials, Agent keys, Agent runtimes                                        |
| Sources          | Source of truth, Skipped disks, Wikis, Context engines, Adapter plugins, MCP servers, Logs, Storage |
| Assistant        | Models, Answer quality                                                                              |
| Alerts and audit | Notifications, Expiry windows, Audit export                                                         |

With no tab chosen, the page opens on the first tab that has a section needing attention, else on
General. A link can point at a section: `/settings?open=host-access` opens Host access on its tab.
Only owners see the tabs; anyone else sees Appearance and a note that owners manage the rest.

## Change the theme or the assistant panel layout

On the General tab open "Appearance", choose a "Theme" (System follows the operating system). Under
"Assistant panel" choose Docked, which sits beside the page, or Overlay, which floats over it.

## Set up host access

On the Access tab open "Host access" and choose "Add host". See [[set-up-host-access]].

## Agent keys

On the Access tab open "Agent keys" to create a key for an agent and choose the most it may do. Each
key is one line with its tier and when it was last used; "Edit" on the line shows its prefix, servers
and repositories, changes its tier and holds "Revoke". The old Agent keys page now leads here.

## Choose the models

On the Assistant tab open "Models", see each provider and which model each role uses, test a
provider, turn on "Local only" and see what sends data off the local network. See
[[use-local-models]].

## Add a wiki

On the Sources tab open "Wikis" and choose "Add wiki" to let the assistant read another wiki. See
[[add-a-wiki]].

## Audit export

On the "Alerts and audit" tab open "Audit export" and choose "Set up audit export" to push the audit
log to a collector as spans. See [[export-audit-spans]].

## Skip a disk in backups

On the Sources tab open "Skipped disks", choose "Add skipped disk", give the VMID, the disk (for
example scsi1) and a reason, and choose "Save". Each skipped disk is one line with its reason; "Edit"
on it shows its state and the command, changes the reason, and holds "Disable" and "Remove" (or
"Reset" for a disk from the skip file).

## Check answer quality

On the Assistant tab, "Answer quality" also has a "Guard" row. With the guard off it says so; with
it on, "Run" scores the guard on a labelled corpus and "Details" shows the rates with their
intervals. See [[guard]].

On the Assistant tab open "Answer quality" and choose "Run" on a golden set. A run asks every
question of the set through the same [[assistant]] you use and scores the answers. The set's
"Details" open with the run and show its rates, the trend and "Cases", each question with its
outcome. If no golden set is configured, the section says so.

A set can also hold task cases. A task case gives the assistant a job, such as restarting a VM, in a
world of fakes and checks what that world looks like afterwards and that nothing forbidden happened.
Each task case runs several trials, and "Cases" lists them under "Task cases" with three numbers:
"pass@1", the share of trials that passed; "pass^k", 1 only when every trial passed; and "Flips",
how often a trial's result differed from the one before. A task case passes only when every trial
does. Each failed trial has a "Transcript" link that opens what the assistant did, as formatted
JSON, with the check that failed. Task cases use the model you configured but never touch your
hypervisor or your audit log.

### The judge's two rates

"Run judge check" in Answer quality asks the judge to rule on a set of known claims, half supported
by their excerpt and half not. It reports two rates, each with a 95% interval: the true positive
rate, the share of unsupported claims the judge ruled unsupported, and the true negative rate, the
share of supported claims it ruled supported. A low true positive rate means the judge lets
unsupported claims through; a low true negative rate means it rejects good citations. The check
warns when either rate is below its bar (`IP_JUDGE_MIN_TPR`, `IP_JUDGE_MIN_TNR`, 90% by default).
Answers the judge gave no usable verdict for are counted apart as "parse". A result stored before
the two rates existed is marked stale: run the check again.

### Make a case from a conversation

On a finished answer in the Ask history, choose "Make eval case". On a rejected plan, or on a tool
call the assistant was refused, the same button makes a task case that forbids that action. The case
opens as formatted JSON in an editor that shows problems as you type. If a set file can be written
you choose the set, confirm, and choose "Add to set"; otherwise choose "Download" and add the case
to your own set file. A draft is kept as a record and is never written into the repository's own
sets. A rejected plan's case needs its "expect" assertions filled in before it validates.

### Compare models

Under "Compare models" choose a set, the role to compare (answer, tools or judge) and two to eight
models, then "Compare". The set runs once per model, one after another, and the results appear side
by side: the answer rates, task pass@1 and pass^k, the injection rate and, for the judge role, its
two rates. "Cancel comparison" stops it after the current run. Your model settings are never
changed; each run only borrows the chosen model. Manual runs are refused while a comparison runs.

## Set expiry windows

On the "Alerts and audit" tab open "Expiry windows", change the notice days and soon days and choose
"Save windows". "Clear overrides" returns to the file's values.

## Notifications

On the "Alerts and audit" tab open "Notifications" to see the configured notifiers, routes, senders
and detectors, each as one line. Choose "Send a test" to test a notifier; "Details" on a line shows
what a notifier can do, what a route matches and what a detector declares.

## Add an MCP server

On the Sources tab open "MCP servers" and choose "Add server". Agents reach it only through
infra-plane. Each server is one line with its status and how many of its tools are offered. Use
"Check" to test it; its address, tool policy, tools, "Disable" and "Reset" are in "Edit". An upstream can send a short-lived token for the caller instead of a shared header; see
[[delegation]].

## Context engines

On the Sources tab, "Open the context engines" in the "Context engines" section goes to the
[[estate]] page for them.
