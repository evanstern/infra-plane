---
id: TASK-60
title: Scheduled drift detection
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T04:59:51Z'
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
- [ ] #1 Phase 1: drift-check contracts, iac-runner port and contract suite
- [ ] #2 Phase 2: iac-fake and iac-terraform adapters
- [ ] #3 Phase 3: drift.check job, records, reconcile, Inbox kinds, operations, redaction
- [ ] #4 Phase 4: config IP_IAC_FILE/IP_IAC, wiring, routes, demo
- [ ] #5 Phase 5: Drift report, stack config diff, reconcile switch, evidence body
- [ ] #6 Phase 6: e2e and docs per adapter; CI check, e2e, gitleaks and deny-list green
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 073 phases 1-6, dispatched to sonnet implementers (phases 1-3, then 4-6).
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives in the Drift report and as the inbox item kind 'drift' under When you can; its schedule is a row on Agents (docs/design/product/SPEC.md sections 6.2, 7.3, 14.2). Uses the Drift family from TASK-48 and the Diff view from TASK-101.
<!-- SECTION:NOTES:END -->
