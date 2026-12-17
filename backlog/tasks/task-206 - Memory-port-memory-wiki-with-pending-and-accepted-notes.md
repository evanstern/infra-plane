---
id: TASK-206
title: 'Memory port: memory wiki with pending and accepted notes'
status: Done
assignee: []
created_date: '2026-12-16T23:29:48Z'
updated_date: '2026-12-17T14:40:25Z'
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
- [x] #1 Pending notes are never read by retrieval
- [x] #2 Accepting or dropping a note works from the Inbox with Undo
- [x] #3 Notes from tainted turns are screened and always wait for confirmation
- [x] #4 Eval cases cover a poisoned memory proposal
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
ADR-0134 + spec 179 (specs/179-memory-wiki). Home and confirm rule decided by Evan 2026-12-17 03:33Z (own git repo, always confirm). Dispatch sonnet-implementer. Gate, PR, merge on green.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
served= from the implementer's report. Deviations: specs/179-memory-wiki/deviations.md (12; no top-bar nav entry, memory eval set separate from demo.json, memory_propose is a direct record operation).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Memory wiki (ADR-0134, spec 179): MemoryPort with git (own repository; pending/accepted/expired folders, one commit per change, optional push with token by env-var name) and fake adapters; IP_MEMORY unset offers nothing. source-memory reads only accepted notes as a cited context source. The assistant proposes notes with memory_propose; provenance, guard screening at stage memory and turn taint are recorded; the Inbox offers Accept/Drop/Open with 15-minute Undo, tainted notes need Open, blocked notes can only be dropped; expiry with renew. /memory page, Settings row, four eval task cases including poisoned proposals. Docs: docs/memory, help note memory, layer page.
<!-- SECTION:FINAL_SUMMARY:END -->
