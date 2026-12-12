---
id: TASK-137
title: 'Try a search: one query against one engine'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-12T10:44:30Z'
updated_date: '2026-12-12T11:48:11Z'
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
- [ ] #1 A query on an engine's Overview calls only that engine's `search`, under its own deadline, and lists the hits with rank, title, id, version and the engine's score or rank.
- [ ] #2 Fetch on a hit shows the fetched text, cut to the same length and treated as quoted source text as in an answer; a "not found" reads as gone.
- [ ] #3 A timeout or a refused connection shows as such, with the time taken; for an unreachable engine the field is disabled and the card says when the engine last answered.
- [ ] #4 No conversation, answer or citation record is written. How the read is audited follows the operator's answer to SPEC §17 Q16.
- [ ] #5 The assistant on an engine page can run the same search through a tool, and its result is cited like any tool result.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 083 (specs/083-engine-try-a-search). Q16 answered: audited like other reads. Built on task-136-wip; implementation dispatched to sonnet-implementer.
<!-- SECTION:PLAN:END -->
