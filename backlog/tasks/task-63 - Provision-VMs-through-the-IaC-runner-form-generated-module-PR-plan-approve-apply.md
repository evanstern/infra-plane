---
id: TASK-63
title: >-
  Provision VMs through the IaC runner: form, generated module, PR, plan,
  approve, apply
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T08:18:03Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-4
dependencies:
  - TASK-53
ordinal: 62000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Provision a VM through IaC (spec specs/076-provision-via-iac). A New VM form driven by provisioning profiles in the IaC file (workspace, repo, path pattern, the operator's own template file with {{field}} placeholders, typed fields with hypervisor pickers) renders a file and a cloud-init preview and runs a speculative plan; vm_propose opens a draft PR through ForgeChangePort after a confirm card. After the operator merges it, an iac.apply gate plan (saved plan at the merge revision, fingerprinted, risky on destroy/replace) applies it after approval. IaC runner port gains capability-flagged speculativePlan/plan/apply/revision (ADR-0064); hypervisor port gains templates (with clone lineage), storages and bridges. Operator answer 2026-12-12: Draft PR, then apply by plan. Real applies need the operator's go-ahead.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Phase 1: contracts, port extensions and contract suites, rendering and escaping
- [ ] #2 Phase 2: iac fake and terraform plan/apply, hypervisor templates, storages and bridges
- [ ] #3 Phase 3: service, records, operations, iac gate family, Inbox kind, job, redaction
- [ ] #4 Phase 4: config profiles, wiring, routes, demo
- [ ] #5 Phase 5: New VM form, preview, confirm card, templates, proposal evidence, apply preview
- [ ] #6 Phase 6: e2e and docs; CI check, e2e, gitleaks and deny-list green
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 076 phases 1-6, dispatched to sonnet implementers.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives as a 'New VM' action on the node page: a form that ends in a plan page with the pull request linked (docs/design/product/SPEC.md sections 7.2, 14.3). No design-system additions.
<!-- SECTION:NOTES:END -->
