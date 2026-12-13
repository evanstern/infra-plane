---

name: settings
title: Settings
description: The Settings page: theme and assistant panel layout, host access, models, wikis, skipped disks, answer quality, expiry windows, notifications and MCP servers.
kind: page
page: /settings
related: [set-up-host-access, use-local-models, add-a-wiki, export-audit-spans, assistant, estate]
---

# Settings

Settings holds your own preferences and the configuration you can change from the app.

## Change the theme or the assistant panel layout

Under "Appearance", choose a "Theme" (System follows the operating system). Under "Assistant panel"
choose Docked, which sits beside the page, or Overlay, which floats over it.

## Set up host access

Under "Host access" choose "Add host". See [[set-up-host-access]].

## Choose the models

Under "Models", see each provider and which model each role uses, test a provider, turn on "Local only"
and see what sends data off the local network. See [[use-local-models]].

## Add a wiki

Under "Wikis" choose "Add wiki" to let the assistant read another wiki. See [[add-a-wiki]].

## Audit export

Under "Audit export" choose "Set up audit export" to push the audit log to a collector as spans. See [[export-audit-spans]].

## Skip a disk in backups

Under "Skipped disks" choose "Add skipped disk", give the VMID, the disk (for example scsi1) and a
reason, and choose "Save".

## Check answer quality

Under "Answer quality", choose "Run" on a golden set. A run asks every question of the set through
the same [[assistant]] you use and scores the answers. "Cases" shows each question with its outcome.
If no golden set is configured, the section says so.

## Set expiry windows

Under "Expiry windows" change the notice days and soon days and choose "Save windows". "Clear
overrides" returns to the file's values.

## Notifications

Under "Notifications" you see the configured notifiers, routes, senders and detectors. Choose "Send
a test" to test a notifier.

## Add an MCP server

Under "MCP servers" choose "Add server". Agents reach it only through infra-plane. Use "Check" to
test it.

## Context engines

"Open the context engines" goes to the [[estate]] page for them.
