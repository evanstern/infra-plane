---
id: TASK-6
title: Ratify the Spec Kit constitution
status: Done
assignee: []
created_date: '2026-12-09T04:08:00Z'
updated_date: '2026-12-09T04:09:00Z'
labels:
  - decision
  - process
dependencies: []
ordinal: 6000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Write .specify/memory/constitution.md: the non-negotiable principles every spec and plan is checked against, derived from ADRs 0001-0009 (and ADR-0010 once accepted). Keep Spec Kit templates consistent with it.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 constitution.md holds versioned principles derived from the ADRs
- [x] #2 Spec Kit templates reference the constitution checks consistently
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Constitution v1.0.0: five principles (no site data; ports and adapters; gate writes at the tool; cite or abstain; vertical slices) plus decision-record, workflow and governance sections. Plan template's Constitution Check lists the five gates; tasks template marks contract and plan/apply tests as required.
<!-- SECTION:FINAL_SUMMARY:END -->
