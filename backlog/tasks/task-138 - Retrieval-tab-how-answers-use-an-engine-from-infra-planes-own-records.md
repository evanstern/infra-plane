---
id: TASK-138
title: 'Retrieval tab: how answers use an engine, from infra-plane''s own records'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T10:44:31Z'
updated_date: '2026-12-12T12:20:24Z'
labels:
  - roadmap
  - context-engines
milestone: m-2
dependencies:
  - TASK-136
ordinal: 129000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Each engine page gains a Retrieval tab that says whether the engine earns its place: the share of answers that cite it, citations per day, stale and gone citations, timeouts, latency, the most cited documents, the evaluation results for golden cases that expect it, and the questions it did not help with. Every number is counted from the per-answer records, so the tab is the same for Akashic, a thin MCP engine and an engine that is unreachable. No port change.

**Depends on.** CE-1, TASK-52 (answer-quality evals; done).

From TASK-135 (design round, decision record docs/decisions/task-135-context-engines.md, SPEC.md §7.4). Card CE-3 in docs/design/context-engines/CARDS.md. Write the Spec Kit spec when its turn comes.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The spec first checks that the per-answer record holds the engine of each citation and of each search that timed out or was skipped; anything missing is added to the record from this card on, and the tab says from when its figures count.
- [x] #2 The stat row, the 14-day chart (with a text equivalent) and the most cited table match a count made directly on the store in a test with fixed answers.
- [x] #3 "Where it did not help" lists questions with the reason (no hit, not in time, not searched) and links to the answer.
- [x] #4 Evaluation shows TASK-52's results filtered to cases that expect this engine, or an empty state when there is none.
- [x] #5 The tab renders for an engine that is unreachable, with no call made to the engine.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 084 (specs/084-engine-retrieval-tab). No operator question open. Built on task-137-wip; implementation dispatched to sonnet-implementer.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented per specs/084-engine-retrieval-tab (plan.md D1 findings: citation engine and routed/timedOut/failed already stored; freshness outcomes were not, so AnswerRecord.freshness added and stored on check). Deviations in specs/084-engine-retrieval-tab/deviations.md. Gates: turbo lint lint:root boundaries tokens build typecheck test eval:demo green except the known local drift-check-redaction failure; e2e engines.spec.ts (8) and qa.spec.ts (2) pass.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

served= is the implementer's own report: the subagent transcript is not readable from this cloud container.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Retrieval tab (spec 084): read model from answer records and engine calls (stat row, 14-day chart with text table, most cited, evaluation filtered by mustCite engine, where it did not help), GET /api/engines/:engine/retrieval, citation check results now stored on the answer record (stale/gone count from then).
<!-- SECTION:FINAL_SUMMARY:END -->
