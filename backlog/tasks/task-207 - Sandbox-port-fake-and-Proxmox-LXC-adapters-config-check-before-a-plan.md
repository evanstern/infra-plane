---
id: TASK-207
title: 'Sandbox port: fake and Proxmox LXC adapters, config check before a plan'
status: Done
assignee: []
created_date: '2026-12-16T23:29:52Z'
updated_date: '2026-12-17T18:44:26Z'
labels:
  - agent-gateway
  - stage-2
  - sandbox
dependencies:
  - TASK-202
  - TASK-203
priority: medium
ordinal: 185000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A sandbox port shaped like the drill-target port (ADR-0040): open, exec, putFile, getFile, close, listLeftovers. No credentials and no network by default, caps and idle timeout, every exec audited, output screened. First use: check a rendered config (for example nginx -t or terraform validate) in a sandbox before a plan, and show 'checked in a sandbox' as evidence on the plan.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Fake and Proxmox LXC adapters pass the port's contract tests
- [x] #2 A plan can carry sandbox-check evidence
- [x] #3 A reaper closes leftover sandboxes
- [x] #4 Cedar decides who may open a sandbox and with what limits
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
ADR-0136 + spec 181 (specs/181-sandbox-port). Schedule and first job agreed by Evan 2026-12-16 23:18Z. Built and tested against fakes only; Proxmox LXC against the real host only with Evan's approval in a live session (AP-OC-5). Dispatch sonnet-implementer. Gate, PR, merge on green.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Built T001-T008 by a sonnet-implementer dispatch (pinned claude-sonnet-5-5); its transcript was lost in a worker restart, so its served model is not re-verified here. Merge of main (205/206) resolved by a second dispatch:
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
AC #1: the proxmox-lxc adapter passes the contract suite against Proxmox API and node-shell fakes only; no write to the real host (needs Evan's approval in a live session). Deviations in specs/181-sandbox-port/deviations.md; notably the IaC recipe is wired but inactive in a running app until a port yields a checkout's files. Gate: 444/444 turbo tasks (store-postgres left to CI).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Adds the sandbox port (ADR-0136, spec 181): contracts, contract suite, sandbox-fake and sandbox-proxmox-lxc adapters, a sandbox service with Cedar sandbox.open and sandbox.open.elevated (closed by default: no credentials, no network, caps and idle timeout, every exec audited and screened), a reaper with a sandbox.leftover Inbox kind, a sandbox-check preview on stack and proxy plans (IaC wired, needs a file source), and Settings Access > Sandbox with a Sandboxes list and Close.
<!-- SECTION:FINAL_SUMMARY:END -->
