# Implementation Plan: Typed log streams

**Spec**: [spec.md](spec.md). Task TASK-37, spec 051.

## Code to touch

- Server: `apps/api/src/api/plans.ts` (the `/log` route, around line 220) and
  `apps/api/src/api/runtime.ts` (the workload stream).
- Contracts: `packages/contracts/src/plans.ts` and `runtime.ts`. Use the existing
  `runtimeLogLineSchema` as the pattern for the line schema.
- Web: `apps/web/app/routes/plans.$id.tsx` (around line 95) and
  `apps/web/app/components/stack-logs.tsx` (around line 83). `lib/live-inventory.ts` is the
  parse pattern to follow.
- Tests: the existing API tests for the plan log stream, and the web tests for the plan page and
  stack logs.
