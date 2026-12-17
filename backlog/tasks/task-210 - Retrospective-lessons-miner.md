---
id: TASK-210
title: 'Retrospective: lessons miner'
status: In Progress
assignee: []
created_date: '2026-12-16T23:30:02Z'
updated_date: '2026-12-17T16:11:50Z'
labels:
  - agent-gateway
  - stage-2
  - retrospective
dependencies:
  - TASK-199
priority: medium
ordinal: 188000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Find fixes that worked again and again (the same action resolving the same alert) and propose them as lessons through knowledge capture (ADR-0051).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Lesson proposals cite the audit rows they came from
- [ ] #2 Accepting one files a lesson through the existing capture flow
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 182 (specs/182-retro-lessons-miner). Dispatch sonnet-implementer. 211 and 213 are cut from this branch (same retrospective files). Gate, PR, merge on green.
<!-- SECTION:PLAN:END -->
