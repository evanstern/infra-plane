---
id: TASK-42
title: 'Host hygiene: OS patch status, reboot-required flags, accounts and SSH keys'
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T02:42:00Z'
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
