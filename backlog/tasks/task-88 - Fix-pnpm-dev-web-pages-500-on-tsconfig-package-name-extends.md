---
id: TASK-88
title: 'Fix pnpm dev: web pages 500 on tsconfig package-name extends'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T06:47:00Z'
updated_date: '2026-12-11T06:50:00Z'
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
- [ ] #1 The README Development steps render / and /gallery with status 200 under pnpm dev
- [ ] #2 The pnpm dev log shows no Vite errors while those pages render
- [ ] #3 A regression check (test or CI step) fails if the dev server cannot render a page
- [ ] #4 pnpm check and bash scripts/check-denylist.sh pass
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
<!-- SECTION:NOTES:END -->
