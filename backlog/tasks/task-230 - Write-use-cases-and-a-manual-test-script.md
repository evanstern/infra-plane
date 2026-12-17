---
id: TASK-230
title: Write use cases and a manual test script
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-17T23:45:08Z'
updated_date: '2026-12-17T23:51:20Z'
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
- [ ] #1 Actors catalogue covers every human, agent and system actor
- [ ] #2 Use cases cover every route and operator task in the help wiki, written as actors and scenes
- [ ] #3 Manual test script: one test per use case scene, repeatable on the demo stack, with setup, steps, expected results and a notes slot
- [ ] #4 Traceability: every test names its use case, help note and existing e2e spec
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Survey routes, help wiki, demo stack, e2e walk.
2. Orchestrator authors docs/use-cases/ (actors, 13 area files, 97 use cases, ~400 scenes) as the spec.
3. Orchestrator writes the script format (docs/use-cases/script/README.md, RESULTS-TEMPLATE.md).
4. Dispatch the per-area script files to sonnet-implementer in 5 lanes (A+B+H, C+I+L+M, D+E, F+G, J+K); each grounds labels in apps/web and e2e, lists gaps.
5. Orchestrator reviews, merges gaps into GAPS.md, commits; ask Evan before push/PR.
<!-- SECTION:PLAN:END -->
