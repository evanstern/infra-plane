---
id: TASK-78
title: Multi-agent SRE team and autonomous remediation under policy
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T19:53:01Z'
labels:
  - placeholder
  - roadmap
  - parked
milestone: m-7
dependencies:
  - TASK-56
  - TASK-71
ordinal: 77000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Triage, investigator, fixer and reviewer agents hand off explicitly, and whitelisted reversible actions may run without approval under a policy.

**Scope (from the design research feature map):**
- Multi-agent SRE team (AG9).
- Autonomous remediation for whitelisted, reversible actions (AG10).

**Builds on:** the investigator agent (TASK-56) and the policy engine (TASK-71).

**Open questions for the spec:**
- Excessive-agency risk (OWASP Agentic Top 10): which actions, if any, may skip approval.

**Readiness:** speculative or a large investment.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Parked. When picked up: hand-offs between agents show on the run page, and autonomy rules on the Policy page (docs/design/product/SPEC.md sections 10, 12, 14.4). No design-system additions yet.
<!-- SECTION:NOTES:END -->
