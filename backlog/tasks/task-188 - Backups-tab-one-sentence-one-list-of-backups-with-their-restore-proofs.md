---
id: TASK-188
title: 'Backups tab: one sentence, one list of backups with their restore proofs'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T05:49:57Z'
updated_date: '2026-12-16T19:16:19Z'
labels:
  - declutter
dependencies: []
ordinal: 166000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The Backups tab of a subject opens with one sentence: whether it is backed up and how often, when the last backup was and its size, and when a restore was last proved. Two buttons: Run a restore drill as the main one, Back up now beside it (Q4). Then one list (Q3): a backup is its time and size, marked when a restore of it was proved, and opens to where it is stored, its file name, the store's check and its restore proof with the checks. The Restore proofs table is removed. What a drill checks, the schedule's details and the form to record a restore by hand open on click. Decision: docs/decisions/task-158-declutter-estate-pages.md. Mock-up: docs/design/declutter/phase-4/round-1/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The tab opens with the sentence and the two buttons
- [x] #2 One list shows each backup with its restore proof inside; the separate proofs table is gone
- [x] #3 The record-by-hand form, the drill's checks and the schedule details are closed by default and one click away
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 157 (specs/157-backups-tab-one-list): tasks.md phases, dispatched to sonnet-implementer in .worktrees/task-188; orchestrator reviews screenshots against the mock-up, merges main in, pnpm check, PR, merge on green.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(served= from the implementer's report; the subagent transcript is not readable on this host.)
Local gate green except store-postgres testcontainers suites (no docker here; CI runs them). e2e walks edited for the new shape, run by CI (no docker demo stack locally).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The Backups tab of a VM or service opens with one sentence (schedule, last backup and size, last proved restore, flags in words) and two buttons: Run a restore drill (main, where drills are configured) and Back up now. One list of backups, newest first, each opening to its store, file, store check and restore proof; the Restore proofs table and the separate Drills block are gone. What a drill checks, the schedule and the record-by-hand form are closed footer items; #restore-proof and #drills open them. The standalone report page shows the same view.
<!-- SECTION:FINAL_SUMMARY:END -->
