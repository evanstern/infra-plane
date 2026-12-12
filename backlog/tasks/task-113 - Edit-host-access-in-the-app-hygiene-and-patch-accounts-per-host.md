---
id: TASK-113
title: 'Edit host access in the app: hygiene and patch accounts per host'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-12T03:33:52Z'
updated_date: '2026-12-12T04:01:55Z'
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

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Hosts can be added and edited in Settings, stored as audited records layered over the hosts file, with each field's source shown
- [ ] #2 Keys are referenced by env-var name only and resolved at use; no key value appears in any response, log or audit entry
- [ ] #3 Changes apply on the next collection or patch without a restart; IP_HYGIENE=ssh works with no hosts file
- [ ] #4 File-only deployments behave as before
- [ ] #5 host_access_list is offered to agents; host access writes are operator-only with preview and inverse
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 064 (specs/064-host-access-settings): host-access records layered over the hosts file (per-field source), keys by env-var name resolved at use, IP_HYGIENE=ssh without a file, SSH adapters over a target provider (no restart), audited operator-only record operations, Settings > Host access. Two phases dispatched to sonnet.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Operator answer 2026-12-12 03:45Z (decision card): keys chosen by env var or secret name; never pasted or stored.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 1: host_access_list appears only when hygiene is configured (hygiene golden), like the other hygiene tools; reset writes a tombstone (store has no delete); ports gain optional refresh().
<!-- SECTION:NOTES:END -->
