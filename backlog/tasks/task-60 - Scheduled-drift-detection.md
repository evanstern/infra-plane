---
id: TASK-60
title: Scheduled drift detection
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T02:43:00Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-4
dependencies:
  - TASK-38
  - TASK-59
ordinal: 59000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Drift is noticed without anyone running anything: scheduled checks compare IaC, config management and each host against the repo and show the differences.

**Scope (from the design research feature map):**
- IaC refresh-only plan, config-management check-mode diff, compose file on host vs repo (D2).
- Opt-in reconciliation per stack: detect, propose, approve, apply (D3).

**Builds on:** the scheduler (TASK-38), the runner (TASK-59), the write gate.

**New ports or adapters:** an IaC runner adapter (shared with TASK-63).

**Open questions for the spec:**
- Whether reconciliation (D3) is in this slice or a later one.

**Readiness:** buildable on APIs that exist today.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->
