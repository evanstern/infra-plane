---
id: TASK-104
title: Patch a VM through a gated plan
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T00:55:28Z'
updated_date: '2026-12-12T03:41:40Z'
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
- [x] #1 HostActionsPort with fake and SSH adapters; the SSH adapter runs only the fixed patch script as the patch account
- [x] #2 host.patch is a gated plan: pending packages in scope listed at plan time, drift on a changed pending set, facts re-collected afterwards
- [x] #3 host.patch is risky: the guard takes a VM safety snapshot first; nodes cannot be patched from infra-plane
- [x] #4 A reboot-required outcome offers a separate vm.reboot plan
- [x] #5 The hygiene section and the hygiene inbox item offer patch plans; the plan card lists the packages
- [x] #6 No live SSH write in this card; the patch adapter is proven against recorded outputs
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

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 2: security-only patch on the demo leaves non-security updates (state updates, not current); From version shows after the patch runs; get_blast_radius enum includes host.patch (derived).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
VM patching (spec 063, ADR-0042), per the operator's answers: a separate patch account (configurable in config today; in-app editing carded as TASK-113) and no patch windows. HostActionsPort (patch only) with fake and SSH adapters; the SSH adapter runs only sudo -n /usr/local/libexec/infra-plane-patch <all|security> as the patch account. host.patch plan kind: pending packages in scope listed at plan time, drift on a changed pending set, risky so the guard takes a VM safety snapshot first, facts re-collected after; nodes refused. Reboot is a separate vm.reboot plan offered from the plan page. Hygiene section patch buttons, inbox secondary action, plan card package list. pnpm check 166/167 (store-postgres no-Docker baseline).
<!-- SECTION:FINAL_SUMMARY:END -->
