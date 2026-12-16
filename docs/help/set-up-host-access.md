---

name: set-up-host-access
title: Set up host access
description: How to tell infra-plane how to reach a host (address, port, users, key variable names) for hygiene checks, patching and restore drills.
kind: task
page: /settings
related: [settings, run-a-restore-drill]
---

# Set up host access

## Steps

1. Open [[settings]], choose the Access tab and open "Host access".
2. Choose "Add host".
3. Fill in "Entity" (for example vm:9005), "Address", "Port" and a "Hygiene user" with its "Key
   variable name".
4. Fill in "Patch user (optional)" and "Drill user (optional)" to enable patching and drills
   ([[run-a-restore-drill]]).
5. Choose "Save host".

A key is named by an environment variable; the key itself is never entered here. A host is one
line: its name, a sentence such as "Signs in." or "Not tested yet.", and a mark when it fails. Use
"Test" on the line to check one host, or "Test all" to check every enabled host one after another.
Its address, its four accounts with where each value comes from, "Disable" and "Enable", and
"Reset" (which removes a host that exists only in the app) are in "Edit".
