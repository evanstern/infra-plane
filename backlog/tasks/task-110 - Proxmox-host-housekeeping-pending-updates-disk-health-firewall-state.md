---
id: TASK-110
title: 'Proxmox host housekeeping: pending updates, disk health, firewall state'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-12T02:53:14Z'
updated_date: '2026-12-12T21:32:47Z'
labels:
  - proxmox
  - roadmap
  - placeholder
dependencies:
  - TASK-66
ordinal: 108000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The health view shows Proxmox host chores: pending package updates, physical disk health, and whether the firewall is on.

**Why.** All read-only API calls infra-plane does not make today: `GET /nodes/{node}/apt/update` (pending updates; refresh with POST), `GET /nodes/{node}/disks/list` and `/disks/smart` (SMART status and wearout), `GET /cluster/firewall/options` and `/nodes/{node}/firewall/options`.

**Scope.**
- Read these through a capability-flagged extension of the hypervisor port or a host-facts source; fake and contract suite gain it.
- Show them in the unified health view (TASK-66), and raise an alert finding for failing SMART or low wearout.
- Read-only. Installing updates or changing firewall rules is out of scope and would need its own card through the gate.

**Open questions for the spec:**
- Which privileges the token needs (`Sys.Audit`, `Sys.Modify` for the apt refresh).
- Whether this belongs with host facts (host-ssh) instead of the hypervisor port.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/110-host-housekeeping, ADR-0093 (operator pick: read via API, refresh by plan): host-housekeeping port (updates, disks/SMART/wearout, firewall, refreshUpdates), Proxmox + fake, check source into health/alerts, gate family housekeeping with node.updates.refresh (operator-only), node Overview panel, get_host_housekeeping, docs. Live refresh needs Evan's go-ahead (W4-OC-3).
<!-- SECTION:PLAN:END -->
