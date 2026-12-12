---
id: TASK-72
title: 'Secrets broker: short-lived credentials for actions'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T23:05:53Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-6
dependencies: []
ordinal: 71000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Actions receive short-lived credentials at apply time. The UI and the LLM never see secret values.

**Scope (from the design research feature map):**
- Secrets broker (I5).

**Builds on:** the write gate and the adapter configuration.

**New ports or adapters:** a secrets port and a first adapter.

**Open questions for the spec:**
- Which password managers support the server flows a broker needs (open research question).

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives on the Secrets page as the broker's state, and as a line on the plan page saying credentials are issued at apply (docs/design/product/SPEC.md sections 12, 14.4). No design-system additions.

Lane D wave 4. Evan's W4-OC-2 pick 2026-12-12 20:53Z: credentials minted by each target system, roots in Vaultwarden. ADR-0101, spec 115 (specs/115-credential-broker). Drafted on task-71-local's worktree; moves to its own branch after TASK-71 merges.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->
