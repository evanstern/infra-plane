---
id: TASK-207
title: 'Sandbox port: fake and Proxmox LXC adapters, config check before a plan'
status: In Progress
assignee: []
created_date: '2026-12-16T23:29:52Z'
updated_date: '2026-12-17T14:41:50Z'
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
- [ ] #1 Fake and Proxmox LXC adapters pass the port's contract tests
- [ ] #2 A plan can carry sandbox-check evidence
- [ ] #3 A reaper closes leftover sandboxes
- [ ] #4 Cedar decides who may open a sandbox and with what limits
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
ADR-0136 + spec 181 (specs/181-sandbox-port). Schedule and first job agreed by Evan 2026-12-16 23:18Z. Built and tested against fakes only; Proxmox LXC against the real host only with Evan's approval in a live session (AP-OC-5). Dispatch sonnet-implementer. Gate, PR, merge on green.
<!-- SECTION:PLAN:END -->
