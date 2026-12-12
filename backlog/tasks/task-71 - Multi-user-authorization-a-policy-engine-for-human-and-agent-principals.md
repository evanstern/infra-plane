---
id: TASK-71
title: 'Multi-user authorization: a policy engine for human and agent principals'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T21:56:00Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-6
dependencies: []
ordinal: 70000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** More than one person can use infra-plane, and a policy decides who or what may run which action on which resource, for people and agents alike.

**Scope (from the design research feature map):**
- Policy engine (I2).
- Tool tiers read-only, reversible, destructive, enforced server-side (I4).

**Builds on:** OIDC sign-in (ADR-0013), agent keys, the write gate.

**New ports or adapters:** an authorization port and a first adapter (for example OpenFGA, Cedar or Casbin).

**Open questions for the spec:**
- Role model for a household or small team.
- Who may approve plans.

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives on the Policy page in the user menu, and on the plan page as who may approve (docs/design/product/SPEC.md sections 12, 14.6). Until it lands the product is designed for one operator. No design-system additions.

Lane D wave 4. Evan's W4-OC-2 picks 2026-12-12 20:52Z: Cedar embedded; roles scoped to resources; owner and operators approve, proposer can't approve own destructive plan. ADR-0100 (Accepted on those picks), spec 113 (specs/113-authorization).

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->
