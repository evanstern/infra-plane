---
id: TASK-42
title: 'Host hygiene: OS patch status, reboot-required flags, accounts and SSH keys'
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T19:52:54Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-0
dependencies:
  - TASK-38
ordinal: 41000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Each VM shows pending patches, whether it needs a reboot, and which accounts and SSH keys it holds.

**Scope (from the design research feature map):**
- OS patch status per VM, reboot-required flags, patch windows (H4).
- Legacy-account and SSH-key audit across VMs (H7).

**Builds on:** the hypervisor inventory and the write gate (patching is a gated write).

**New ports or adapters:** a host-agent or remote-execution adapter.

**Open questions for the spec:**
- Agentless (SSH) or agent-based collection.
- Whether patching itself is in this slice or a later one.

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives as the hygiene section of the Health tab on VM and node pages, the host section of the Hygiene report, and an inbox item kind under When you can (docs/design/product/SPEC.md sections 6.2, 7.2, 7.3). Needs a state family this design does not define; propose it in this card's spec (docs/design/design-system/additions-proposal.md section 5).
<!-- SECTION:NOTES:END -->
