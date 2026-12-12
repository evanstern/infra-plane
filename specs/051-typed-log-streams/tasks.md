# Tasks: Typed log streams

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-37, spec 051.
Commit as `TASK-37 T0xx: <summary>`. Tests first.

- [x] T001 Tests: contract schemas (good and bad frames), server frames parse against schemas, web skips malformed frames and handles `end`
- [x] T002 Build: schemas, typed server frames, web parsing; no casts left
- [x] T003 `pnpm check` and record totals

## Totals (T003)

`pnpm check --continue`: 150 of 151 tasks pass; the only failure is `@infra-plane/store-postgres#test`
(no container runtime here, baseline). Web: 62 files, 665 tests. Contracts: 179 tests. Server: 479
tests. Core: 1,215 tests. API: 13 tests. New: `contracts/test/log-frames.test.ts` (4 schemas, good
and bad frames), the plan log and workload `end` stream tests in `apps/server/test`,
`web/test/plan-log.test.tsx`, the added stack-logs cases, and `web/test/no-event-casts.test.ts`
(SC-001). `e2e/plans` (SC-002) is CI only and not run locally.
