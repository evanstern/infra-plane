---
id: TASK-206
title: 'Memory port: memory wiki with pending and accepted notes'
status: In Progress
assignee: []
created_date: '2026-12-16T23:29:48Z'
updated_date: '2026-12-17T12:44:35Z'
labels:
  - agent-gateway
  - stage-2
  - memory
dependencies:
  - TASK-202
priority: medium
ordinal: 184000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A memory port, first adapter a git-backed folder with pending and accepted notes. Retrieval reads only accepted notes, through the context-source port. Notes are accepted by confirmation with Undo, screened by the guard, expire, and carry provenance. Settle the folder home and auto-accept rule (ADR-0127 open questions) in the spec.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Pending notes are never read by retrieval
- [ ] #2 Accepting or dropping a note works from the Inbox with Undo
- [ ] #3 Notes from tainted turns are screened and always wait for confirmation
- [ ] #4 Eval cases cover a poisoned memory proposal
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
ADR-0134 + spec 179 (specs/179-memory-wiki). Home and confirm rule decided by Evan 2026-12-17 03:33Z (own git repo, always confirm). Dispatch sonnet-implementer. Gate, PR, merge on green.
<!-- SECTION:PLAN:END -->
