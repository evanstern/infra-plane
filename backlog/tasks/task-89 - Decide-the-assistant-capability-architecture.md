---
id: TASK-89
title: Decide the assistant capability architecture
status: To Do
assignee: []
created_date: '2026-12-11T17:43:21Z'
labels:
  - roadmap
  - assistant
milestone: m-3
dependencies: []
references:
  - docs/design/assistant/capabilities.md
ordinal: 88000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The operator ratifies, amends or rejects the assistant architecture, recorded as ADRs.

**Scope.** Four decisions: one capability registry with effect classes (read, ui, record, change); a core-owned chat tool loop with tool calling as an optional LLM feature; display blocks filled from tool results by reference; assist profiles per view. The five open decisions in the design note are settled here.

**Proposal.** Scope comes from docs/design/assistant/capabilities.md (2026-12-11). Write the spec with Spec Kit when its turn comes. Dependencies are proposed, not operator decisions.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Each of the four decisions is an ADR, accepted or rejected by the operator
- [ ] #2 The five open decisions in the design note each have a recorded answer
- [ ] #3 Cards that depend on a rejected decision are updated or closed
<!-- AC:END -->
