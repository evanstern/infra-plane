---
id: TASK-183
title: 'Run page: a brief, the proposed plan in place, then tabs'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T05:44:45Z'
updated_date: '2026-12-17T00:48:17Z'
labels:
  - declutter
dependencies:
  - TASK-177
ordinal: 161000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The agent run page is titled with what was asked. Under it: the state, one sentence on where the run stands (a finished run's result, marked as the agent's words) and three facts. When the run waits on a plan, the plan block is on the page with its buttons, so a plan that is not destructive is approved there (Q1); a destructive plan is approved only on its own page. Then tabs: What it did, What it thinks (investigations), About this run. A tool call is one line in words, its result; the tool id and the formatted request and answer open in place. Decision: docs/decisions/task-158-declutter-automation.md. Mock-up: docs/design/declutter/phase-3/round-1/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The run page shows the brief and the tabs as the mock-up has them
- [x] #2 A waiting run shows its plan's block; a non-destructive plan can be approved there
- [x] #3 A tool call row leads with its result and opens to its tool id, request and answer, JSON formatted
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/155-run-page-brief. Built on lane A's TASK-177 branch (PR 168) ahead of its merge. sonnet-implementer in .worktrees/task-183.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(served= is from the implementer's own report; the subagent transcript is not readable on this host.)
Deviations: the runtime keeps only a tool call's summary, so Answer shows only when a raw result exists (else says so); run-page approvals send no via (only chat and plan-page exist; ADR-0130 decision 5 already allows the run page); no reply-to-agent control exists, so the line under the plan carries Cancel run only.
Local: web 1603 and ui 490 tests pass; lint:root 0 errors; e2e agents (4), investigator (2), paperclip (2, paperclip stack), fix-pull-requests (1) passed locally. Screenshots: /mnt/project-files/declutter-build/task-183/.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The agent run page is a brief (what was asked, state, one sentence, three facts; a finished run's result marked as the agent's words), the proposed plan's shared block in place with Approve and run / Approve only / Reject for a plan that is not destructive (link only for a destructive one), then tabs What it did, What it thinks, About this run. Tool calls are one line led by their result, opening to tool id, request and answer as formatted JSON. Spec 155.
<!-- SECTION:FINAL_SUMMARY:END -->
