---
id: TASK-48
title: 'Desired vs actual: repo registry vs disk vs running, and doc-vs-reality diffs'
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T19:52:55Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-1
dependencies:
  - TASK-45
ordinal: 47000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** A three-way view shows what the IaC repo declares, what is on each host, and what is running. Documented facts that disagree with live state are listed.

**Scope (from the design research feature map):**
- Registry vs disk vs running reconciliation (B2).
- Doc-vs-reality diff (A3).

**Builds on:** inventory (TASK-45), the Akashic context source, live-state-wins (ADR-0007).

**New ports or adapters:** an IaC-repo source that reads the desired-state declarations.

**Open questions for the spec:**
- How a realm declares its service registry (ties to the adopter manifest, TASK-74).

**Readiness:** buildable on APIs that exist today.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives in the matrix's In sync column, the Drift report, the Changes tab of a stack (three-way view), the Docs tab (documents that disagree with live state), and as the inbox item kind 'drift' under When you can (docs/design/product/SPEC.md sections 6.2, 7.1, 7.2, 7.3). Carries the Drift family; uses the Diff view from TASK-101 (docs/design/design-system/additions-proposal.md sections 1.2, 4.4).
<!-- SECTION:NOTES:END -->
