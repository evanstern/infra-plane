---
id: TASK-213
title: 'Retrospective: policy-hint miner'
status: In Progress
assignee: []
created_date: '2026-12-16T23:30:13Z'
updated_date: '2026-12-17T17:16:59Z'
labels:
  - agent-gateway
  - stage-2
  - retrospective
dependencies:
  - TASK-199
  - TASK-203
priority: low
ordinal: 191000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Suggest policy changes from evidence: repeated denials of the same request (a missing binding) and reversible plans approved unchanged every time (candidates for agent autonomy, see TASK-78). Suggestions only, never applied.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Hints cite the decisions they came from
- [ ] #2 Nothing is applied without an operator editing policy
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 184 (specs/184-retro-policy-hints), cut from TASK-211's branch (same retrospective files). Suggestions only; no policy write path. Dispatch sonnet-implementer. PR after 211.
<!-- SECTION:PLAN:END -->
