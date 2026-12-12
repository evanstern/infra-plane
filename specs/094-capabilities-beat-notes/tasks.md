# Tasks: Capabilities beat notes

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-118, spec 094.
Commit each task as `TASK-118 T0xx: <summary>`. Tests first.

- [x] T001 Tests: capabilities chunk content, absence, cap; the live case
- [x] T002 Build: qa-capabilities, qa wiring, prompt rule
- [x] T003 `pnpm check` and record totals here

## Totals (T003)

`pnpm check --continue`: 332 of 332 tasks successful.

- core: 2806 passed, 5 skipped (2811)
- server: 1010 passed (no golden changed)
- web: 1160 passed
- store-postgres: 37 passed
- contracts: 538 passed; ui: 414 passed
