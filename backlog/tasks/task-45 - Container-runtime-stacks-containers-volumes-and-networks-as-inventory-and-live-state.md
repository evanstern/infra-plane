---
id: TASK-45
title: >-
  Container runtime: stacks, containers, volumes and networks as inventory and
  live state
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T20:45:27Z'
labels:
  - placeholder
  - roadmap
  - slice
  - foundation
milestone: m-1
dependencies: []
ordinal: 44000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Inventory reaches below the VM: each VM's stacks, containers, volumes and networks, with on-demand container logs and gated container actions. The same adapter is a live-state source for Q&A.

**Scope (from the design research feature map):**
- Live inventory host → VMs → stacks → containers → volumes and mounts (B1, second half).
- Container logs on demand with search and follow (E1).
- Container actions (restart, stop) through the write gate, as slice 1 did for VMs.

**Builds on:** slice 1 (inventory UI, write gate, audit, MCP tools) and the live-state context source (ADR-0007).

**New ports or adapters:** a container-runtime port and a Docker Engine API adapter, with a fake for tests and the demo stack.

**Open questions for the spec:**
- How the server reaches each VM's engine: TLS socket, SSH tunnel, or a small relay.
- Whether this slice is merged into backup proof (see TASK-39).

**Readiness:** buildable on APIs that exist today.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Assistant design: Container port reads register as capabilities with table and log displays. (Proposed 2026-12-11, docs/design/assistant/capabilities.md.)

Product design (TASK-96): Lives in the estate tree (stack level), on the Stack page with containers, volumes and networks as rows, and on the Logs tab; container actions are entity-header actions that make a plan (docs/design/product/SPEC.md sections 4, 5.5, 7.2, 14.3). Uses the entity frame from TASK-97. No new family required here.
<!-- SECTION:NOTES:END -->
