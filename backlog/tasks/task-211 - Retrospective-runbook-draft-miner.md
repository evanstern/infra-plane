---
id: TASK-211
title: 'Retrospective: runbook-draft miner'
status: In Progress
assignee: []
created_date: '2026-12-16T23:30:06Z'
updated_date: '2026-12-17T16:37:12Z'
labels:
  - agent-gateway
  - stage-2
  - retrospective
dependencies:
  - TASK-199
priority: low
ordinal: 189000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Detect the same sequence of operations run by hand repeatedly and propose a draft executable runbook (ADR-0074).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A repeated-sequence detector finds sequences above a configurable count
- [ ] #2 A proposal opens a draft runbook with the sequence as cells
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 183 (specs/183-retro-runbook-drafts), cut from TASK-210's branch (same retrospective files). Dispatch sonnet-implementer. PR after 210.
<!-- SECTION:PLAN:END -->
