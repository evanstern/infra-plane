---
id: TASK-212
title: 'Retrospective: memory miner'
status: Done
assignee: []
created_date: '2026-12-16T23:30:09Z'
updated_date: '2026-12-17T23:06:36Z'
labels:
  - agent-gateway
  - stage-2
  - retrospective
dependencies:
  - TASK-199
  - TASK-206
priority: low
ordinal: 190000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Propose stable facts about the estate and the operator's preferences as pending notes in the memory wiki.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Memory proposals land as pending notes with audit citations
- [x] #2 Tainted sources are marked and always wait for confirmation
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 185 (specs/185-retro-memory-miner). Cut from task-213 (same retrospective files). Dispatch sonnet-implementer. Gate, PR after 209, merge on green.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Merged main (213 squash via ours trick, 208, 209). Gate: 452/452 turbo tasks (store-postgres left to CI). Deviations in specs/185-retro-memory-miner/deviations.md. Known limit: the runner reads only rows after the last verified row, so with a weekly schedule the routine-time pattern sees about one week and effectively fires only on a first run or after a gap; widening the read is a spec 177 decision.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Adds the retrospective memory miner (spec 185). Three code-built patterns over operator-initiated audit rows: a usual input value for an operation (secret-named fields excluded), a repeated decline of an operation on a target, and a routine weekday/hour (window of 21+ days). Each finding is filed as a PENDING memory note (proposer miner/memory, audit seqs as provenance, guard-screened, tagged retro-key:<key>); nothing accepts automatically (asserted). The review page's Accept/Dismiss are the note's Accept/Drop with the same confirmation, Undo and taint rules; tainted notes need Open first, blocked ones can only be dropped. De-dup by tag and a 90-day hold after a drop; memory off records memory: memory-off.
<!-- SECTION:FINAL_SUMMARY:END -->
