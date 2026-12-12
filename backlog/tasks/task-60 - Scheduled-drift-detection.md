---
id: TASK-60
title: Scheduled drift detection
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T05:46:10Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-4
dependencies:
  - TASK-38
  - TASK-59
ordinal: 59000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Scheduled drift detection with opt-in reconcile. Spec: specs/073-scheduled-drift. A drift.check job kind gathers stack drift (spec 056), config-management drift (spec 058 runner check-diff at the last deployed revision) and IaC drift (new iac-runner port: terraform CLI adapter running terraform or tofu with a refresh-only plan, plus a fake), stores a drift-check record and raises Inbox items. Stacks opted in (config or the stack page) get one stack.deploy plan to the declared revision; only the operator approves. Operator answer 2026-12-12: Terraform/OpenTofu, with reconcile.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Phase 1: drift-check contracts, iac-runner port and contract suite
- [x] #2 Phase 2: iac-fake and iac-terraform adapters
- [x] #3 Phase 3: drift.check job, records, reconcile, Inbox kinds, operations, redaction
- [x] #4 Phase 4: config IP_IAC_FILE/IP_IAC, wiring, routes, demo
- [x] #5 Phase 5: Drift report, stack config diff, reconcile switch, evidence body
- [x] #6 Phase 6: e2e and docs per adapter; CI check, e2e, gitleaks and deny-list green
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 073 phases 1-6, dispatched to sonnet implementers (phases 1-3, then 4-6).
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives in the Drift report and as the inbox item kind 'drift' under When you can; its schedule is a row on Agents (docs/design/product/SPEC.md sections 6.2, 7.3, 14.2). Uses the Drift family from TASK-48 and the Diff view from TASK-101.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phases 1-3 and 4-6 dispatched to sonnet; ADR-0061; deviations D1-D18 (notably D5: stack.deploy params.redeploy so reconcile can redeploy the same revision; D8: check-diff previews on plans now also redact secret assignments). e2e ran on the dev server here; CI runs it on the demo compose.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Scheduled drift detection with opt-in reconcile (spec 073, ADR-0061). A drift.check scheduler job kind gathers stack drift (spec 056), config-management drift (the deploy runner's check-mode diff at the last deployed revision) and IaC drift from a new iac-runner port (terraform adapter that runs terraform or tofu with a refresh-only plan, never apply; plus a fake), stores a drift-check record and raises drift.detected (with config evidence) and iac.drifted Inbox items. Stacks opted in by config (IP_IAC_FILE reconcile list) or by the Reconcile switch on the stack page get at most one stack.deploy plan to the declared revision; only the operator approves and applies. Drift report shows Last checked and an Infrastructure section; the stack Changes tab shows the config diff; get_drift is extended and list_drift_checks added. Only resource addresses and attribute names are kept, never values. docs/iac-runners.md and docs/drift-checks.md.
<!-- SECTION:FINAL_SUMMARY:END -->
