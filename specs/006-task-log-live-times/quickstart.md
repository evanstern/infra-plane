# Quickstart: validate live task-log times

Prerequisites: this branch, `pnpm install`, the demo stack for step 3.

1. `pnpm check`. Expected: green, including the new gate task-log cases (a reader faster than the
   capture gets only timed lines; a multi-page final log is stored complete).
2. `pnpm exec vitest run packages/core/test/gate-task-log.test.ts`. Expected: every case passes.
3. Run the e2e suite in both colour schemes against a fresh demo stack (orchestrator). Expected:
   pass, including the quickstart's log-time assertion.
