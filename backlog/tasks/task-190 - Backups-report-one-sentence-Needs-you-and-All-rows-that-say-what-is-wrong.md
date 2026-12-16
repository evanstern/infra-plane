---
id: TASK-190
title: 'Backups report: one sentence, Needs you and All, rows that say what is wrong'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-16T06:18:54Z'
updated_date: '2026-12-16T16:54:48Z'
labels:
  - declutter
dependencies: []
ordinal: 168000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The Backups report opens with one sentence (how many subjects are backed up with a restore proved, how many need the operator) and two tabs, Needs you and All, opening on Needs you; with nothing to act on the tab says so and the page opens on All (Q1). A row is the subject with its kind as an icon, its last backup with its size, and its restore proof; on Needs you the row says what is wrong in words, built from the subject's flags. The store's check and the schedule move to the subject's Backups tab, which a row opens (Q2). The sources line folds to one line; a source that is down still shows as an alert. Decision: docs/decisions/task-158-declutter-reports.md. Mock-up: docs/design/declutter/phase-5/round-1/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The report opens on Needs you, with All one tab away
- [ ] #2 A Needs you row says what is wrong in words
- [ ] #3 A row shows the subject, its last backup and its restore proof and opens the subject's Backups tab
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 158 (specs/158-backups-report-needs-you): tasks.md phases, dispatched to sonnet-implementer in .worktrees/task-190; orchestrator reviews screenshots against the mock-up, merges main in, pnpm check, PR, merge on green.
<!-- SECTION:PLAN:END -->
