---
id: TASK-66
title: Unified health view and healthcheck-of-healthchecks
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T21:16:02Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-5
dependencies:
  - TASK-45
ordinal: 65000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** One view joins uptime checks, host and container metrics, hypervisor state and container health. Checks that never fail, never run or are misconfigured are flagged.

**Scope (from the design research feature map):**
- Unified health view (E5).
- Healthcheck-of-healthchecks (E6).
- Log-size and disk-pressure guard (E9).

**Builds on:** inventory (TASK-45), the hypervisor adapter.

**New ports or adapters:** an uptime-monitor adapter and a metrics adapter (for example Gatus and Beszel).

**Open questions for the spec:**
- Which monitors to support first.

**Readiness:** buildable on APIs that exist today.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives in the matrix's Monitored column, the Health report, the Health tab of every entity, and as the inbox item kinds 'check down' (Cannot wait) and 'check silent' (This week) (docs/design/product/SPEC.md sections 6.2, 7.1, 7.3). Uses the Check family, which TASK-98 adds first for 'Sources reporting'; 'down' on the danger hue needs the rule change in TASK-101 (docs/design/design-system/additions-proposal.md sections 1.2, 1.6).
<!-- SECTION:NOTES:END -->
