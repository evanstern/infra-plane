---
id: TASK-159
title: 'Plan brief: each action family declares a title, a sentence and key facts'
status: In Progress
assignee: []
created_date: '2026-12-16T05:06:26Z'
updated_date: '2026-12-16T15:43:41Z'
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
- [ ] #1 The plan contract carries a brief and every action family the gate owns declares one
- [ ] #2 A drill.run plan's brief names the backup's time and size and the temporary VM id before approval
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 140 (specs/140-plan-brief). Contract + gate-built brief per family; drill temp VM id at plan time. Dispatch sonnet-implementer.
<!-- SECTION:PLAN:END -->
