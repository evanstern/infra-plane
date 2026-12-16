---

name: settings
title: Settings
description: The Settings page in five tabs, General, Access, Sources, Assistant and Alerts and audit, where each section is one line that opens: theme and assistant panel, host access, agent keys, models, wikis, skipped disks, answer quality, expiry windows, notifications and MCP servers.
kind: page
page: /settings
related: [set-up-host-access, use-local-models, add-a-wiki, export-audit-spans, assistant, estate]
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

On the Access tab open "Agent keys" to create a key for an agent, choose the most it may do, and
revoke it. The old Agent keys page now leads here.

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
example scsi1) and a reason, and choose "Save".

## Check answer quality

On the Assistant tab open "Answer quality" and choose "Run" on a golden set. A run asks every
question of the set through the same [[assistant]] you use and scores the answers. "Cases" shows each
question with its outcome. If no golden set is configured, the section says so.

## Set expiry windows

On the "Alerts and audit" tab open "Expiry windows", change the notice days and soon days and choose
"Save windows". "Clear overrides" returns to the file's values.

## Notifications

On the "Alerts and audit" tab open "Notifications" to see the configured notifiers, routes, senders
and detectors. Choose "Send a test" to test a notifier.

## Add an MCP server

On the Sources tab open "MCP servers" and choose "Add server". Agents reach it only through
infra-plane. Use "Check" to test it.

## Context engines

On the Sources tab, "Open the context engines" in the "Context engines" section goes to the
[[estate]] page for them.
