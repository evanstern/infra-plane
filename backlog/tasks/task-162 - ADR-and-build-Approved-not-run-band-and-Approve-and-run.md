---
id: TASK-162
title: 'ADR and build: Approved-not-run band and Approve and run'
status: Done
assignee: []
created_date: '2026-12-16T05:06:38Z'
updated_date: '2026-12-16T19:23:10Z'
labels:
  - declutter
dependencies:
  - TASK-160
ordinal: 150000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Write the ADR for offering approve and apply as one press on a plan that is not destructive: two gate steps and two audit entries remain, Approve only stays, a destructive plan keeps two separate steps. Then build the button and the 'Approved. Nothing has run yet.' band with Run now, on the plan page and wherever a plan block shows (P6, Q3). Decision: docs/decisions/task-158-declutter-plan-runbook.md. Mock-up: docs/design/declutter/round-2/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 An accepted ADR records the rule
- [x] #2 An approved plan that has not run says so, with one button to run it
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 146 (specs/146-approve-and-run). ADR-0130 Accepted at sign-off (2026-12-16 15:42Z). Stacked on TASK-160. Dispatch sonnet-implementer.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
served= is from the implementer's report (subagent transcript not readable on this host).
Implementer's calls: a screen that passes no onApproveAndRun falls back to plain Approve; in the chat block, 'Not applied yet' and the 'Apply on the plan page' link are replaced by the band; a destructive approved plan's block links to its plan page to run it. e2e walks use /^Approve( only| rollback| delete)$/ then Run now, and audit-kind.spec uses Approve and run. Screenshots: /mnt/project-files/declutter-build/task-162/.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
A pending plan that is not destructive offers Approve and run (approve, then apply: two gate calls and two audit entries), Approve only, and Reject. An approved plan that has not run shows the band 'Approved. Nothing has run yet.' with Run now, when the approval lapses, and the reason if the apply was refused. This shows on the plan page and in the chat block. ADR-0130 Accepted; SPEC.md 8.2 amended (spec 146).
<!-- SECTION:FINAL_SUMMARY:END -->
