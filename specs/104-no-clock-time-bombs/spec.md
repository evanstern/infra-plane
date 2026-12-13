# Feature Specification: No clock time bombs in tests

**Feature branch:** `claude/project-thread-k8jklu` · **Card:** TASK-146 · **Spec:** 104
**Status:** Final (hygiene card; its acceptance criteria are the scope, W4-OC-1).

## Context

Two tests went red on main on 2026-12-12 once real time passed their pinned clock plus a short
deadline (`packages/llm-fake/test/log-drafts.test.ts`, fixed in PR 91;
`apps/server/test/drift-check-redaction.test.ts`, fixed in PR 98). Both pinned the test clock
while a fake or adapter compared a deadline with the real `Date.now()`. A sweep with a require
shim that moves every no-argument `new Date()` and `Date.now()` 2 hours ahead failed 49 test
files. Many likely share one cause: stores and fakes read real time for leases and deadlines
instead of the injected clock.

## Design decisions

- **D1. Shim.** `scripts/clock-shift.cjs`, loaded with `NODE_OPTIONS=--require`, subclasses
  `Date` so a no-argument `new Date()` and `Date.now()` return real time plus
  `CLOCK_SHIFT_MS` (default 7,200,000). `Date` with arguments, `Date.UTC`, `Date.parse` and
  `instanceof Date` behave as before. Vitest workers inherit it (check that `NODE_OPTIONS`
  reaches forked/threaded workers; set it in the vitest config's `poolOptions` env or
  `execArgv` if not).
- **D2. Fix the cause once.** store-memory, llm-fake, iac-fake, the deploy-runner fakes and any
  other fake or store that compares a deadline, lease or expiry takes the injected clock (the
  same `clock: () => Date` the services already get) and never reads `Date.now()` or
  `new Date()` for that comparison. Where a test pins a clock, the stores and fakes it builds get
  that clock (W4-OC-5). Production code paths that legitimately read wall time keep a default
  of `() => new Date()` at the composition root only.
- **D3. Remaining files.** For each test still red under the shim after D2, either pass the
  pinned clock through to what it builds, or derive its deadline from real time. Never loosen an
  assertion or skip a test to get green.
- **D4. Proof.** The full unit suite (`pnpm test` through turbo, not e2e) passes with
  `CLOCK_SHIFT_MS` at +2 hours and at +3 days.
- **D5. CI job.** `.github/workflows/ci.yml` gains a job "clock shift" that installs, builds as
  `check` does, and runs the unit tests twice with the shim (+2 h, +3 days). It needs Postgres
  for store-postgres tests the same way `check` gets it; if store-postgres cannot run there,
  exclude only that package and say so in the job.
- **D6. Docs.** A testing note (`docs/testing.md`, new, linked from the README or contributing
  docs where tests are described) says how to pin a clock without a bomb: inject one clock into
  everything the test builds; never compare a pinned time with real time; derive deadlines from
  the injected clock; how to run the shim locally.

## Acceptance criteria

1. Fakes (llm-fake, iac-fake, deploy fakes) and store-memory compare deadlines and leases with
   the injected clock, never `Date.now()`, or the tests pass deadlines derived from real time.
2. The full test suite passes with the clock shifted +2 h and +3 days by a checked-in shim
   (`scripts/clock-shift.cjs`).
3. A CI job runs the unit tests with the shifted clock, so a new time bomb fails at PR time.
4. Docs (testing notes) say how to pin a clock without creating a bomb.
