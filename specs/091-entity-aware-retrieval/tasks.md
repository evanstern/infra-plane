# Tasks: Entity-aware retrieval

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-114, spec 091.
Commit each task as `TASK-114 T0xx: <summary>`. Tests first.

- [x] T001 Tests: name matching; the live word-match case; failure/timeout accounting; dedupe; entityNames errors and cache; mustNotContain
- [x] T002 Build: qa-query, qa options, prompt rule, contracts + eval runner + web case table, server wiring
- [x] T003 Demo eval case, docs; `pnpm eval:demo` within thresholds
- [x] T004 `pnpm check` and record totals here

## Totals (T004)

`pnpm check --continue`: 332 of 332 turbo tasks successful (lint, lint:root, boundaries, tokens,
build, typecheck, test, eval:demo).

- core 2791 passed, 5 skipped
- server 1010 passed
- web 1160 passed
- contracts 538 passed
- source-fake 25 passed
- all packages together: 8010 tests passed
- `pnpm eval:demo`: 17 of 17 cases passed (16 before, plus `entity-named-in-question`); without
  `entityNames` the new case fails with `missing-citation`, so it covers the change
