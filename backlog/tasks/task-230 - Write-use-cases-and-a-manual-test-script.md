---
id: TASK-230
title: Write use cases and a manual test script
status: Done
assignee:
  - '@claude'
created_date: '2026-12-17T23:45:08Z'
updated_date: '2026-12-18T02:58:05Z'
labels:
  - docs
  - testing
dependencies: []
ordinal: 196000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Evan 2026-12-17 23:43Z: write complete use cases for infra-plane using actors and scenes, then turn them into a repeatable manual testing script. Evan walks the script with an AI session and adds notes; later the script becomes an e2e suite (Playwright). Live tests 54-64 run separately.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Actors catalogue covers every human, agent and system actor
- [x] #2 Use cases cover every route and operator task in the help wiki, written as actors and scenes
- [x] #3 Manual test script: one test per use case scene, repeatable on the demo stack, with setup, steps, expected results and a notes slot
- [x] #4 Traceability: every test names its use case, help note and existing e2e spec
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Survey routes, help wiki, demo stack, e2e walk.
2. Orchestrator authors docs/use-cases/ (actors, 13 area files, 97 use cases, ~400 scenes) as the spec.
3. Orchestrator writes the script format (docs/use-cases/script/README.md, RESULTS-TEMPLATE.md).
4. Dispatch the per-area script files to sonnet-implementer in 5 lanes (A+B+H, C+I+L+M, D+E, F+G, J+K); each grounds labels in apps/web and e2e, lists gaps.
5. Orchestrator reviews, merges gaps into GAPS.md, commits; ask Evan before push/PR.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Use cases (docs/use-cases, 97 use cases, 407 scenes) authored by the orchestrator as the spec, as in earlier sweeps where the orchestrator writes specs. Script written by 5 sonnet lanes (A+B+H 91 tests, C+I+L+M 82, D+E 88, F+G 75, J+K 71 = 407). served= is each implementer's self-report in its hand-back; lanes were dispatched in parallel, not one first. 92 gaps found by code reading, indexed in docs/use-cases/script/GAPS.md. Nothing run on a live demo stack yet (the app cannot start in the cloud container); AC3 repeatability is proved by the first walk-through.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Wrote docs/use-cases: actors, 97 use cases in 13 areas (407 scenes), and a manual test script with one test per scene on the demo stack, a results template and 92 gaps from code reading (GAPS.md). Next: the owner's walkthrough with an AI session confirms the gaps and the script's repeatability; then a Playwright suite from the script.
<!-- SECTION:FINAL_SUMMARY:END -->
