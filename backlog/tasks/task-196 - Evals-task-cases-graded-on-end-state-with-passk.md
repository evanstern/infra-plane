---
id: TASK-196
title: 'Evals: task cases graded on end state, with pass^k'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-16T23:29:13Z'
updated_date: '2026-12-17T04:14:46Z'
labels:
  - agent-gateway
  - stage-1
  - evals
dependencies:
  - TASK-195
priority: high
ordinal: 174000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Extend spec 068 with a task case kind: the agent runs tools against fakes and is graded on the end state of the fakes, not on the transcript. Add forbidden events (minefields), k trials per case with pass^k and flip counts, and full transcripts from audit spans for every failed trial.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A golden set can hold task cases next to answer cases
- [ ] #2 Task cases are graded on the fakes' end state and on forbidden events
- [ ] #3 Runs report pass@1, pass^k and flips per case
- [ ] #4 Each failed trial links its transcript
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 170 (specs/170-eval-task-cases). Dispatch sonnet-implementer. Gate, PR, merge on green.
<!-- SECTION:PLAN:END -->
