---
id: TASK-211
title: 'Retrospective: runbook-draft miner'
status: Done
assignee: []
created_date: '2026-12-16T23:30:06Z'
updated_date: '2026-12-17T20:13:00Z'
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
- [x] #1 A repeated-sequence detector finds sequences above a configurable count
- [x] #2 A proposal opens a draft runbook with the sequence as cells
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 183 (specs/183-retro-runbook-drafts), cut from TASK-210's branch (same retrospective files). Dispatch sonnet-implementer. PR after 210.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Built T001-T004 by a sonnet-implementer dispatch (pinned claude-sonnet-5-5, tier=sonnet); its transcript was lost in a worker restart, so the served model is not re-verified here. Merged 210's squash (ours trick) and main (207, 217) cleanly. Gate: 444/444 turbo tasks (store-postgres left to CI). Deviations in specs/183-*/deviations.md.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Adds the retrospective runbook-drafts miner (spec 183). findRepeatedSequences groups an operator's operations into sessions and finds sequences (with at least one change) repeated above IP_RETRO_RUNBOOK_MIN_COUNT, skipping ones an existing runbook already covers. A proposal builds a draft runbook in ADR-0074 cell syntax (secret-looking arguments become parameters with no example), and accepting opens the existing Runbook change capture prefilled, citing the audit rows, so nothing is written until the operator confirms. The lessons stub-conversation helper is shared (capture-stub.ts).
<!-- SECTION:FINAL_SUMMARY:END -->
