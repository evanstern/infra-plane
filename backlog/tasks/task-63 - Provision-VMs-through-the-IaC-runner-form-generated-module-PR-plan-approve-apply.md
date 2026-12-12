---
id: TASK-63
title: >-
  Provision VMs through the IaC runner: form, generated module, PR, plan,
  approve, apply
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T09:27:56Z'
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
- [x] #1 Phase 1: contracts, port extensions and contract suites, rendering and escaping
- [x] #2 Phase 2: iac fake and terraform plan/apply, hypervisor templates, storages and bridges
- [x] #3 Phase 3: service, records, operations, iac gate family, Inbox kind, job, redaction
- [x] #4 Phase 4: config profiles, wiring, routes, demo
- [x] #5 Phase 5: New VM form, preview, confirm card, templates, proposal evidence, apply preview
- [x] #6 Phase 6: e2e and docs; CI check, e2e, gitleaks and deny-list green
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 076 phases 1-6, dispatched to sonnet implementers.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives as a 'New VM' action on the node page: a form that ends in a plan page with the pull request linked (docs/design/product/SPEC.md sections 7.2, 14.3). No design-system additions.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Operator chose "Draft PR, then apply by plan" on the W3-OC-1/OC-2 card 2026-12-12 07:48Z. Deviations D1-D35 in specs/076-provision-via-iac/deviations.md. Demo control port 9510. A first real apply against the hypervisor needs the operator's go-ahead.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Spec 076: IaC runner port gains capability-flagged speculativePlan, saved plan, apply and revision (ADR-0064, partly superseding ADR-0061), implemented by iac-terraform (temp-copy speculative plan, 0700 plan dir, apply off unless enabled) and iac-fake; hypervisor port gains templates with clone lineage, storages and bridges (fake and Proxmox, read only). Provisioning profiles in the IaC file render the operator's own template and a cloud-init preview with per-format escaping; vm_preview and the operator-only vm_propose confirm card open a draft PR through ForgeChangePort; the iac gate family (iac.apply: saved plan at the merge revision, fingerprinted, destructive on destroy/replace, iac.behind refusal) applies after approval. Records vm-proposal and iac-apply, the vm.proposal Inbox kind, the vm-proposals.read job, Timeline events; New VM form and preview, templates on node pages, proposal page, apply preview; e2e/provisioning.spec.ts; docs/provisioning.md and iac-runners.md.
<!-- SECTION:FINAL_SUMMARY:END -->
