---
id: TASK-210
title: 'Retrospective: lessons miner'
status: Done
assignee: []
created_date: '2026-12-16T23:30:02Z'
updated_date: '2026-12-17T19:13:30Z'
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
- [x] #1 Lesson proposals cite the audit rows they came from
- [x] #2 Accepting one files a lesson through the existing capture flow
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 182 (specs/182-retro-lessons-miner). Dispatch sonnet-implementer. 211 and 213 are cut from this branch (same retrospective files). Gate, PR, merge on green.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Built T001-T004 by a sonnet-implementer dispatch (pinned claude-sonnet-5-5, tier=sonnet); its transcript was lost in a worker restart, so the served model is not re-verified here. Main (205, 206, 207, 217) merged in cleanly. Gate: 444/444 turbo tasks (store-postgres left to CI). Deviations in specs/182-retro-lessons-miner/deviations.md.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Adds the retrospective lessons miner (spec 182). When the same change operation keeps resolving the same alert group on a target (default: 3 repeats, fix within 60 min), the weekly retrospective proposes a lesson citing the audit rows. Accepting opens the existing lesson capture prefilled on a stub conversation, so the lesson is written only after the operator confirms it. With capture off, findings are skipped and counted (lessons: capture-off). The alerts.intake audit row now records groupIds.
<!-- SECTION:FINAL_SUMMARY:END -->
