---
id: TASK-159
title: 'Plan brief: each action family declares a title, a sentence and key facts'
status: Done
assignee: []
created_date: '2026-12-16T05:06:26Z'
updated_date: '2026-12-16T16:53:19Z'
labels:
  - declutter
dependencies: []
ordinal: 147000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The gate builds a plain-words brief from the plan's own parameters (never a model): title, one sentence, three to six key facts. A drill names its backup by time and size, its temporary VM id, what it touches, how long, what it leaves. Identifiers and file names ride as each fact's fine print (P1, P2, Q2). Decision: docs/decisions/task-158-declutter-plan-runbook.md. Mock-up: docs/design/declutter/round-2/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The plan contract carries a brief and every action family the gate owns declares one
- [x] #2 A drill.run plan's brief names the backup's time and size and the temporary VM id before approval
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 140 (specs/140-plan-brief). Contract + gate-built brief per family; drill temp VM id at plan time. Dispatch sonnet-implementer.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
served= is from the implementer's report (subagent transcript not readable on this host).
Calls made by the implementer: a risky plan's brief adds a 'Safety: a snapshot is taken first' fact; briefs write times in IP_TIMEZONE (GateOptions.timeZone); a drill's duration comes from the newest applied drill.run for that VM; the drill port gained optional freeId/isIdFree and prepare(targetId), and the fingerprint gained targetFree, so a taken temporary id drifts the plan.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Every plan carries a brief built by the gate from its own data: a plain title, one sentence and 3 to 6 facts, with identifiers as fine print. Every action family declares one (coverage test over all PLAN_ACTIONS). A drill names its backup by time and size and its temporary VM id before approval, chosen at plan time (spec 140). The declutter build sweep runbook rides this PR.
<!-- SECTION:FINAL_SUMMARY:END -->
