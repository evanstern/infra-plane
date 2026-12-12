# Tasks: Approve in chat without opening the raw change

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-116, spec 093.
Commit each task as `TASK-116 T0xx: <summary>`. Tests first.

- [x] T001 ADR-0080 (and index row)
- [x] T002 Tests: approve enabled, destructive unchanged, closed by default, labelled params, preview lines
- [x] T003 Build: plan card, chat block, plan page, gallery, docs; token check
- [x] T004 e2e updates; run the affected e2e specs locally against the demo
- [x] T005 `pnpm check` and record totals here

## Totals (T005)

- `pnpm check --continue` (lint, boundaries, tokens, build, typecheck, test, eval:demo): exit 0,
  332 turbo tasks successful. Unit tests: 8023 passed, 74 skipped, 0 failed across all packages
  (ui 414, web 1160).
- Token check: PASS (73 pairs, no new colour tokens).
- e2e against the local demo (Playwright): 223 passed, 2 skipped, 0 failed. Affected specs
  (`pass-through-tools`, `quickstart`) 12 of 12 passed.
