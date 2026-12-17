---
id: TASK-165
title: 'ADR and build: one approval for a run''s commands'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T05:06:47Z'
updated_date: '2026-12-17T00:22:41Z'
labels:
  - declutter
dependencies:
  - TASK-164
ordinal: 153000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Write the ADR for an approval that covers every command of one runbook run, each shown in full before approval: offered as a choice when the run starts, commands only, never a destructive step, and a failed command stops the run. Then build the choice on the run start (Q4). Decision: docs/decisions/task-158-declutter-plan-runbook.md. Mock-up: docs/design/declutter/round-2/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 An accepted ADR records what one approval covers and its limits
- [x] #2 The run start offers 'Ask me at each command' and 'Show me both commands now and approve once'
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
ADR-0131 (Accepted at sweep sign-off 2026-12-16) lands here; spec specs/154-run-approval. Built on task-164-wip (TASK-164, ADR-0132) ahead of its merge. sonnet-implementer in .worktrees/task-165.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(served= is from the implementer's own report; the subagent transcript is not readable on this host.)
The run approval is an operator-only API route, never a tool-registry operation (the qa-plan-chat guard forbids approving operations in the registry); spec 154 amended. Additions beyond the spec: the step request's useRunApproval (covered steps run only on the operator's explicit press, ADR-0131 decision 5), the step view's command (to show every command before the run), approvalWindowMinutes from IP_PLAN_TTL_MINUTES.
Local gate after merging TASK-164 and main: turbo 387 of 388 green (store-postgres needs Docker). e2e runbooks 2 of 2 passed locally (production entry, demo fakes, throwaway Postgres). Screenshots: /mnt/project-files/declutter-build/task-165/.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
ADR-0131 lands Accepted. A runbook with two or more commands offers Ask me at each command or Show me the commands now and approve once at its start. Approving once shows every command resolved for the run, records a run approval (one runbook.run.approved audit entry with fingerprints), and each covered command is still its own host.command plan, approved through the gate via runbook-run and applied when the operator drives the run to it. Fingerprint mismatch, destructive plans and tool cells are never covered; a failed command ends the approval; it lapses with the run or the plan expiry window. Spec 154.
<!-- SECTION:FINAL_SUMMARY:END -->
