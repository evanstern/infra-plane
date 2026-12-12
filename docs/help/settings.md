---

title: Settings
page: /settings
---

# Settings

Settings holds your own preferences and the configuration you can change from the app.

## Change the theme or the assistant panel layout

Under "Appearance", choose a "Theme" (System follows the operating system). Under "Assistant panel"
choose Docked, which sits beside the page, or Overlay, which floats over it.

## Set up host access

Under "Host access" choose "Add host". Fill in "Entity" (for example vm:9005), "Address", "Port"
and a "Hygiene user" with its "Key variable name". "Patch user (optional)" and "Drill user
(optional)" enable patching and drills. A key is named by an environment variable; the key itself
is never entered here. Choose "Save host". Use "Test connection" to check it, "Edit" to change it
and "Reset" to remove it.

## Skip a disk in backups

Under "Skipped disks" choose "Add skipped disk", give the VMID, the disk (for example scsi1) and a
reason, and choose "Save".

## Check answer quality

Under "Answer quality", choose "Run" on a golden set. A run asks every question of the set through
the same assistant you use and scores the answers. "Cases" shows each question with its outcome.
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

"Open the context engines" goes to the Estate page for them.
