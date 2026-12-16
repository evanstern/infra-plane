---
id: TASK-191
title: >-
  Health, Storage, Drift, Hygiene and Expiry reports: the shape of the Backups
  report
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-16T06:18:58Z'
updated_date: '2026-12-16T17:12:06Z'
labels:
  - declutter
dependencies:
  - TASK-190
ordinal: 169000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Each of the other Estate reports takes the shape settled on the Backups report (Q3): one sentence on top with the count that matters, the tabs Needs you and All, rows that say what is wrong in words and open the subject's own page, and details that belong to one subject moved to that subject's page. Each report's sentence, row and moved columns are specified at sweep time; internal breakdown is one subtask per report. The coverage matrix on the Estate page stays as built. Decision: docs/decisions/task-158-declutter-reports.md. Mock-up: docs/design/declutter/phase-5/round-1/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Each of the five reports opens on Needs you with a sentence on top
- [ ] #2 The coverage matrix is unchanged
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 159 (specs/159-reports-report-shape), on TASK-190's ReportFrame; branch cut from task-190-wip, main merged in after 190 merges. One subtask-phase per report, dispatched to sonnet-implementer.
<!-- SECTION:PLAN:END -->
