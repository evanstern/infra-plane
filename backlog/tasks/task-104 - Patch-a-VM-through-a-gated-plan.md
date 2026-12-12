---
id: TASK-104
title: Patch a VM through a gated plan
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-12T00:55:28Z'
updated_date: '2026-12-12T03:34:02Z'
labels:
  - roadmap
  - slice
dependencies:
  - TASK-42
ordinal: 102000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The operator patches a VM's pending updates (all, or security only) through a plan that shows the packages, is approved, and is applied through the write gate, with a reboot as a separate step when needed.

**Builds on:** TASK-42 host hygiene (host-facts port, SSH adapter, pending updates), ADR-0009 (gated writes), the plan flow.

**Operator decision (2026-12-11):** TASK-42 reports only; patching is this later card.

**Open questions for the spec:** whether the host-facts port grows a write operation or a separate host-actions port carries it; patch windows; what the sudo rule allows.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 HostActionsPort with fake and SSH adapters; the SSH adapter runs only the fixed patch script as the patch account
- [ ] #2 host.patch is a gated plan: pending packages in scope listed at plan time, drift on a changed pending set, facts re-collected afterwards
- [ ] #3 host.patch is risky: the guard takes a VM safety snapshot first; nodes cannot be patched from infra-plane
- [ ] #4 A reboot-required outcome offers a separate vm.reboot plan
- [ ] #5 The hygiene section and the hygiene inbox item offer patch plans; the plan card lists the packages
- [ ] #6 No live SSH write in this card; the patch adapter is proven against recorded outputs
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 063 (specs/063-vm-patching): HostActionsPort (patch only) with fake and SSH adapters (separate patch account, fixed sudo script), host.patch plan kind (risky: safety snapshot first; drift on pending set; re-collect after), reboot as a separate vm.reboot plan, hygiene section and inbox actions. Two phases dispatched to sonnet.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Operator answers 2026-12-12 03:13Z: patch account = separate account (Evan: 'the answer for US should be separate patch account'; it must also be configurable in the app, not only config/env — carded as TASK-107); no patch windows.
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Correction: the in-app host access card is TASK-113 (107-112 were taken by other lanes).
<!-- SECTION:NOTES:END -->
