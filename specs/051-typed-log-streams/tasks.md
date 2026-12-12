# Tasks: Typed log streams

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-37, spec 051.
Commit as `TASK-37 T0xx: <summary>`. Tests first.

- [ ] T001 Tests: contract schemas (good and bad frames), server frames parse against schemas, web skips malformed frames and handles `end`
- [ ] T002 Build: schemas, typed server frames, web parsing; no casts left
- [ ] T003 `pnpm check` and record totals
