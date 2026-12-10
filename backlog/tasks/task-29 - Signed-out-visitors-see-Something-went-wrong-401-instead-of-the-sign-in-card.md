---
id: TASK-29
title: >-
  Signed-out visitors see 'Something went wrong (401)' instead of the sign-in
  card
status: Done
assignee:
  - '@claude'
created_date: '2026-12-10T05:49:00Z'
updated_date: '2026-12-10T06:00:00Z'
labels:
  - web
  - auth
  - bug
dependencies: []
priority: high
ordinal: 28000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found 2026-12-10 on the first production deploy. A signed-out visit to / renders the root ErrorBoundary ('Request failed (401): sign-in required'). The root loader returns operator null and App would render the Sign in card (apps/web/app/root.tsx), but the child route's loader runs in parallel, calls the API, gets 401 from requireSession (apps/server/src/auth/session.ts:200), and throws, so the root boundary wins. The demo stack likely never shows it. Fix: child loaders must not throw on 401: return a signed-out marker or redirect to /auth/sign-in, for every route under apps/web/app/routes. Add a test that a signed-out GET of each route renders the sign-in card or redirects, never the error boundary.

Spec: specs/023-signed-out-loaders
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A signed-out GET of / and of every route under apps/web/app/routes shows the sign-in card or redirects to /auth/sign-in
- [x] #2 A test covers the signed-out render of every route
- [x] #3 Spec phase: Reproduce
- [x] #4 Spec phase: Signed-out marker and shared card (US1, US2)
- [x] #5 Spec phase: Verify (orchestrator)
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 023. Fix: a loader-only wrapper loadSignedIn() in api.ts turns a 401 ApiError into a SIGNED_OUT marker; each route renders a shared SignInCard on the marker. Chose the marker over redirect('/auth/sign-in'): /auth/sign-in is a server route that a clientLoader redirect cannot reach without redirectDocument, and a redirect from / would sign the operator straight back in after sign-out while the provider session lives. request() stays unchanged (mutations share it). Tests: vitest for the wrapper and the six route guards; Playwright e2e for a signed-out visit of all ten routes.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Claimed 2026-12-10 on branch task-29-signed-out-loaders. Worktree deviation: nested at <session-worktree>/.worktrees/task-29 (harness write guard refuses the root's .worktrees/).

Reproduced 2026-12-10 on a demo stack built from origin/main 023181a: a fresh browser with no session cookie at / shows 'Something went wrong / Request failed (401): sign-in required' after hydration. The server HTML is correct (ssr.test.ts passes); the 401 comes from the route clientLoader in the browser.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Implementer red run (T001) against the unfixed demo stack: 6 of 10 failed (/, /vms/9001, /plans, /plans/<missing>, /conversations, /audit); /ask, /ask/<missing>, /agent-keys and /design passed (no clientLoader). Vitest red 11/11 before the change; pnpm check green after.

Green run (T008) 2026-12-10: demo stack rebuilt from this branch; pnpm e2e 22/22 passed, including all 10 signed-out routes. The same browser that showed the 401 error at / now shows the Sign in card. AC #1 evidence: e2e/signed-out.spec.ts green. AC #2 evidence: e2e/signed-out.spec.ts (10 routes) plus apps/web/test/signed-out.test.tsx (wrapper and six route guards).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Route clientLoaders now return a SIGNED_OUT marker on a 401 (loadSignedIn in api.ts) instead of throwing, and each route renders the shared SignInCard on it. Signed-out visits of every route show the Sign in card, never the error boundary. Marker chosen over a redirect so sign-out cannot bounce straight back into sign-in.
<!-- SECTION:FINAL_SUMMARY:END -->
