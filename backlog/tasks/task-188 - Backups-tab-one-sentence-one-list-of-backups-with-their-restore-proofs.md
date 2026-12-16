---
id: TASK-188
title: 'Backups tab: one sentence, one list of backups with their restore proofs'
status: To Do
assignee: []
created_date: '2026-12-16T05:49:57Z'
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
- [ ] #1 The tab opens with the sentence and the two buttons
- [ ] #2 One list shows each backup with its restore proof inside; the separate proofs table is gone
- [ ] #3 The record-by-hand form, the drill's checks and the schedule details are closed by default and one click away
<!-- AC:END -->
