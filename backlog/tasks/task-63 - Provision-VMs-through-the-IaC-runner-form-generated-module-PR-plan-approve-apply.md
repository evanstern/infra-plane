---
id: TASK-63
title: >-
  Provision VMs through the IaC runner: form, generated module, PR, plan,
  approve, apply
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T19:52:58Z'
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
**Outcome.** A new VM is a form that produces an IaC change as a pull request, shows the plan, and applies after approval.

**Scope (from the design research feature map):**
- Provision via IaC (C6).
- Clone and template management, cloud-init preview (C7).

**Builds on:** the write gate, the forge adapter (TASK-53), the hypervisor port.

**New ports or adapters:** an IaC runner adapter (Terraform or OpenTofu).

**Open questions for the spec:**
- Whether the runner drives OpenTofu unchanged (open question from the research).

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives as a 'New VM' action on the node page: a form that ends in a plan page with the pull request linked (docs/design/product/SPEC.md sections 7.2, 14.3). No design-system additions.
<!-- SECTION:NOTES:END -->
