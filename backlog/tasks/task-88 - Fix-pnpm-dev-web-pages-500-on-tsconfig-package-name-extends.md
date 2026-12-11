---
id: TASK-88
title: 'Fix pnpm dev: web pages 500 on tsconfig package-name extends'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T06:47:00Z'
updated_date: '2026-12-11T06:55:00Z'
labels:
  - bug
  - dev
dependencies: []
ordinal: 87000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Under `pnpm dev` (README Development steps) every web page returns 500. The dev log shows `[vite] Internal server error: Tsconfig not found @infra-plane/config/tsconfig/base.json` from builtin:vite-resolve resolveId, raised under @react-router/dev while apps/server/dist/dev.js serves a page. The production build renders the same pages. Reproduced on origin/main at 02e09ed on 2026-12-10. Cause area: apps/web enables Vite 8 `resolve.tsconfigPaths`, which reads the tsconfig of each imported workspace file; those tsconfigs extend the package name @infra-plane/config/tsconfig/base.json.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The pnpm dev log shows no Vite errors while those pages render
- [x] #2 A regression check (test or CI step) fails if the dev server cannot render a page
- [x] #3 pnpm check and bash scripts/check-denylist.sh pass
- [x] #4 The README Development steps render /, /plans, /audit and /design (and /backups on the TASK-39 tip) with status 200 under pnpm dev
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Diagnosis (2026-12-11, origin/main 02e09ed): reproduced 500 on / under pnpm dev. Trigger is `resolve: { tsconfigPaths: true }` in apps/web/vite.config.ts: Vite 8.4.1's builtin resolver loads the tsconfig of imported workspace files and cannot resolve their package-name extends. Linking @infra-plane/config into the root node_modules does not help. Replacing tsconfigPaths with an explicit `~` -> apps/web/app alias renders / with 200 (verified by experiment, reverted). /backups and /gallery do not exist on main (TASK-39 adds them); on main verify /, /plans, /audit, /design.
1. apps/web/vite.config.ts: replace tsconfigPaths with resolve.alias for ~ -> ./app. Do the same in apps/web/vitest.config.ts so one mechanism serves both.
2. Regression test in apps/web/test: start Vite with the real config in middleware mode and ssrLoadModule server.ts, then render / through createWebHandler; assert 200 with no thrown error. Confirm it fails with tsconfigPaths restored.
3. Run pnpm check and scripts/check-denylist.sh; rerun the README dev steps.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Worktree deviation: nested under the session worktree at .claude/worktrees/gracious-wright-4f9e90/.worktrees/devfix (harness write guard), branch task-88-dev-server-tsconfig.
Pre-dispatch check (2026-12-11): with the alias experiment applied, signed in through the fake issuer in a browser; /, /plans, /audit, /design, /ask, /conversations, /agent-keys all 200; 21 workspace /@fs/ modules loaded client-side; dev log free of Vite errors (only favicon.ico 404 and first-load dep re-optimization). Experiment reverted.
Unscheduled advisor consult before dispatch (phase=unscheduled-pre-dispatch, outcome=adopted): the served model is not visible in this session's transcript, so no Advisor line is written.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Orchestrator verification (2026-12-11): red-green rerun (tsconfigPaths restored -> dev-server.test.ts fails with 'Tsconfig not found'; alias -> passes). Live README steps over [::1]:8080: / /plans /audit /design /@vite/client all 200, zero [vite] errors. Same patch on the TASK-39 tip (a38c7de, detached scratch worktree, removed): / and /backups 200, no Vite errors. /gallery is not a route on main or on the TASK-39 tip (the design gallery is /design), so AC #4 names the real routes. pnpm check 79/79, check-denylist clean.
Test note: the regression test runs Vite in a child node process with the Vitest/pnpm env (NODE_PATH, NODE_ENV, MODE, ... VITEST*) stripped; with that env inherited the bug did not reproduce.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Replaced resolve.tsconfigPaths with an explicit ~ -> ./app alias in apps/web vite and vitest configs: Vite 8's resolver cannot resolve the package-name extends in workspace tsconfigs, so every dev page returned 500. Added apps/web/test/dev-server.test.ts, which starts Vite with the real config in middleware mode and renders pages; verified red with the old config.
<!-- SECTION:FINAL_SUMMARY:END -->
