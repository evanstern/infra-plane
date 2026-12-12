---
id: TASK-137
title: 'Try a search: one query against one engine'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T10:44:30Z'
updated_date: '2026-12-12T12:00:54Z'
labels:
  - roadmap
  - context-engines
milestone: m-2
dependencies:
  - TASK-136
ordinal: 128000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** At the top of an engine's Overview the operator types a query and sees what that engine alone returns, in the engine's own order, with each hit's version and score and a way to fetch its text. It answers "why did it not cite X" in one step. The query runs on a path that skips the fan-out and fusion; it is not a port change, and nothing is recorded as an answer. The same path gives the assistant a "search only this engine" tool on the engine's profile.

**Depends on.** CE-1. Related: TASK-114 (the assistant has no way to search again with its own query; this path is one).

From TASK-135 (design round, decision record docs/decisions/task-135-context-engines.md, SPEC.md §7.4). Card CE-2 in docs/design/context-engines/CARDS.md. Write the Spec Kit spec when its turn comes.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A query on an engine's Overview calls only that engine's `search`, under its own deadline, and lists the hits with rank, title, id, version and the engine's score or rank.
- [x] #2 Fetch on a hit shows the fetched text, cut to the same length and treated as quoted source text as in an answer; a "not found" reads as gone.
- [x] #3 A timeout or a refused connection shows as such, with the time taken; for an unreachable engine the field is disabled and the card says when the engine last answered.
- [x] #4 No conversation, answer or citation record is written. How the read is audited follows the operator's answer to SPEC §17 Q16.
- [x] #5 The assistant on an engine page can run the same search through a tool, and its result is cited like any tool result.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 083 (specs/083-engine-try-a-search). Q16 answered: audited like other reads. Built on task-136-wip; implementation dispatched to sonnet-implementer.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented on task-137-wip (4 commits). Pipeline (turbo run lint lint:root boundaries tokens build typecheck test eval:demo): 316/316 tasks pass. e2e/engines.spec.ts 6/6 on the production server over Postgres, plus assistant-panel, mcp-sources, qa, shell specs 63/63. AC5 is proven by registration, profile, evidence and tool-set tests (search_engine/fetch_engine_item read ops with evidence, on estate.engine tools); no live LLM assistant run was exercised. Deviations in specs/083-engine-try-a-search/deviations.md (lastAnsweredAt on the detail, error code on results, requires engines.configured for MCP, one restyled table).

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

served= is the implementer's own report: the subagent transcript is not readable from this cloud container.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Try a search (spec 083): trySearch/tryFetch on one engine under its own deadline, POST /api/engines/:engine/search and /fetch audited as reads (Q16), card first on the engine Overview, read operations search_engine and fetch_engine_item on the estate.engine profile.
<!-- SECTION:FINAL_SUMMARY:END -->
