---
id: TASK-190
title: 'Backups report: one sentence, Needs you and All, rows that say what is wrong'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T06:18:54Z'
updated_date: '2026-12-16T19:53:41Z'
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
- [x] #1 The report opens on Needs you, with All one tab away
- [x] #2 A Needs you row says what is wrong in words
- [x] #3 A row shows the subject, its last backup and its restore proof and opens the subject's Backups tab
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 158 (specs/158-backups-report-needs-you): tasks.md phases, dispatched to sonnet-implementer in .worktrees/task-190; orchestrator reviews screenshots against the mock-up, merges main in, pnpm check, PR, merge on green.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(served= from the implementer's report; the subagent transcript is not readable on this host.)
Local gate green except store-postgres testcontainers suites (no docker; CI runs them). New shared ReportFrame (components/reports/report-frame.tsx) and a shadcn Tabs in packages/ui; TASK-191 reuses them.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5 (CI fix: service rows link to the service tab only when the catalog has that service)
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The Backups report opens with one sentence (subjects backed up with a restore proved, how many need you) and tabs Needs you and All (?tab=all), opening on Needs you or on All when nothing needs you. A row is the kind icon, the subject, its last backup and size, and its restore proof; on Needs you it says what is wrong in words. Rows open the subject's Backups tab. Source check and Schedule columns moved to that tab; the sources line folds, a down source is still an alert.
<!-- SECTION:FINAL_SUMMARY:END -->
