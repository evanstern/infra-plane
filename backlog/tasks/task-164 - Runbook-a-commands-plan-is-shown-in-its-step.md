---
id: TASK-164
title: 'Runbook: a command''s plan is shown in its step'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T05:06:44Z'
updated_date: '2026-12-16T22:50:18Z'
labels:
  - declutter
dependencies:
  - TASK-159
  - TASK-162
  - TASK-163
ordinal: 152000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A command step shows its plan in place: exact command, host, account, what it changes, Approve and run, then its output in the step. The plan page stays reachable from the step's fine print. No second page is needed to finish a run (P8). Decision: docs/decisions/task-158-declutter-plan-runbook.md. Mock-up: docs/design/declutter/round-2/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A two-command runbook can be run start to finish without leaving its page
- [x] #2 Each command still creates its own plan and audit entries
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
ADR-0132 (Proposed, operator to accept before merge) and spec specs/153-runbook-step-plan. Built on lane A's TASK-162 branch (PR 164) ahead of its merge. sonnet-implementer in .worktrees/task-164.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(served= is from the implementer's own report; the subagent transcript is not readable on this host.)
ADR-0132 accepted by Evan by decision card 2026-12-16 22:20Z.
Deviations recorded from the build: the preview carries no destructive flag, so a destructive step is detected after the proposal and then only links to its plan page (never approved in the step); a plan with warnings is not approved in the step (links to its plan page); a record-effect tool cell keeps Confirm/Cancel (no plan).
Local gate: turbo 387 of 388 green (store-postgres needs Docker). e2e runbooks and agents passed locally against the production entry with demo fakes. Screenshots: /mnt/project-files/declutter-build/task-164/.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
A runbook step that writes shows its plan in place: exact command, host, account and what it changes, with Approve and run, Approve only (then the Approved, nothing has run yet band with Run now) and Skip this step; output opens in the step and reads continue. One press proposes, checks the plan matches what was shown, approves and applies; each command keeps its own plan and audit entries. Destructive plans and plans with warnings go to their plan page. ADR-0132 (accepted). Spec 153.
<!-- SECTION:FINAL_SUMMARY:END -->
