---
id: TASK-191
title: >-
  Health, Storage, Drift, Hygiene and Expiry reports: the shape of the Backups
  report
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T06:18:58Z'
updated_date: '2026-12-16T20:35:02Z'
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
- [x] #1 Each of the five reports opens on Needs you with a sentence on top
- [x] #2 The coverage matrix is unchanged
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 159 (specs/159-reports-report-shape), on TASK-190's ReportFrame; branch cut from task-190-wip, main merged in after 190 merges. One subtask-phase per report, dispatched to sonnet-implementer.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(served= from the implementer's report; the subagent transcript is not readable on this host.)
Local gate green except store-postgres testcontainers suites (no docker; CI runs them). Judgment calls: Health filters replaced by the tabs; learned baselines stay on the entity Health tab; Storage 'failed' read as an unreachable instance; Hygiene 'unknown accounts or keys' not built (no such state in the data); Drift workspaces stay under All; Expiry tunnels count as items.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5 (CI fix: six e2e walks aligned with the report shape; run locally against a hand-built demo, 19/19)
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Health, Storage, Drift, Hygiene and Expiry reports take the Backups report's shape on the shared ReportFrame: one sentence with the count that matters, Needs you and All tabs opening on Needs you, rows that say what is wrong in words (one pure, tested words module per report) and open the subject's own page. Hygiene keeps the SSH keys table under All. The coverage matrix and the Logs report are unchanged.
<!-- SECTION:FINAL_SUMMARY:END -->
