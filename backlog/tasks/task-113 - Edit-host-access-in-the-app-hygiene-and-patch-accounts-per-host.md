---
id: TASK-113
title: 'Edit host access in the app: hygiene and patch accounts per host'
status: To Do
assignee: []
created_date: '2026-12-12T03:33:52Z'
labels:
  - roadmap
  - slice
dependencies:
  - TASK-104
ordinal: 105000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The operator sets, per host target, the hygiene (read-only) account and the patch account in Settings, not only in the hosts file: user, address, port, known-hosts entry, and the name of the secret that holds each key (never the key itself). In-app settings are stored as records, audited, and layered over the file (the file stays the baseline for config-as-code; the app shows where each value comes from).

**Why:** Evan, 2026-12-12 on TASK-104: which account applies patches must be configurable in the app as well as through config or env vars; for his own setup, a separate patch account.

**Builds on:** TASK-42 (hosts file), TASK-104 (patch account config), the record store and audit.

**Open questions for the spec:** how a key reaches the server when set in the app (a secret reference resolved from env or a secrets source, never pasted); whether app edits may remove file-defined targets or only override fields; relation to TASK-74 (realm configuration as data).
<!-- SECTION:DESCRIPTION:END -->
