---
id: TASK-149
title: 'Assistant tool: search the knowledge sources with its own query'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T20:38:45Z'
updated_date: '2026-12-13T06:10:25Z'
labels:
  - cited-qa
  - assistant
dependencies: []
priority: medium
ordinal: 139000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Follow-up of TASK-114 (spec 091). The assistant cannot search the notes again with its own query when the first retrieval missed. A read tool that searches the configured knowledge sources and returns hits as citable chunks needs a documented-provenance path: tool results are live chunks today (ADR-0050), so notes found this way must keep provenance documented.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The assistant can search the knowledge sources with a query it writes, inside the tool loop
- [x] #2 Notes found this way are cited with documented provenance, not live
- [x] #3 A test covers a first retrieval that misses and a tool search that finds the note
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 120 (wave 5 lane A): knowledge_search (navigation) + knowledge_fetch (document evidence, provenance documented) over the answer path's knowledge sources; rule 13; demo eval case. One sonnet dispatch.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
docs_index left the assist base set (kept in chat base and agent sets) so the Inbox profile stays at 15 tools; personal sources are excluded from the tools (opt-in is per turn).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
knowledge_search (navigation, untrusted hits) and knowledge_fetch (document evidence, provenance documented, item version) over the answer path's non-personal document sources, through a shared searchAndFuse/fetchSourceItem in qa-query.ts and a knowledge service in OperationServices. Rule 13. Demo eval case knowledge-search-miss. Spec 120.
<!-- SECTION:FINAL_SUMMARY:END -->
