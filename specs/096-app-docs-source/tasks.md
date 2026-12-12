# Tasks: App docs source

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-123, spec 096.
Commit each task as `TASK-123 T0xx: <summary>`. Tests first.

- [x] T001 ADR-0081 (Proposed) and README row
- [x] T002 `docs/help/` operator guides from the real UI
- [x] T003 Tests, then build: source-app-docs package
- [x] T004 Tests, then build: server config and wiring, Dockerfile, prompt rule, web label
- [x] T005 Demo eval case, docs; `pnpm eval:demo` within thresholds
- [x] T006 `pnpm check` and record totals here

## Totals (T006)

`pnpm check --continue` passed: 336 of 336 tasks successful (lint, boundaries, tokens, build,
typecheck, test, eval:demo). Passing tests: about 8,080 over 679 test files across the workspace,
counted from the replayed turbo logs. Packages this task touched:

- `source-app-docs`: 11 tests (new package).
- `server`: 1,026 tests in 109 files; `web`: 1,173 in 109 files; `core`: 2,806 passed, 5 skipped.
- `pnpm eval:demo`: 18 of 18 cases pass, every threshold at 100% (the new case is
  `how-to-create-schedule`).
- `pnpm-lock.yaml`: only the `source-app-docs` importer and the server's workspace link were added.
