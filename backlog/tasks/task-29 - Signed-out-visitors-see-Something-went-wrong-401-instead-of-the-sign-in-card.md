---
id: TASK-29
title: >-
  Signed-out visitors see 'Something went wrong (401)' instead of the sign-in
  card
status: To Do
assignee: []
created_date: '2026-12-10T05:49:00Z'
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
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A signed-out GET of / and of every route under apps/web/app/routes shows the sign-in card or redirects to /auth/sign-in
- [ ] #2 A test covers the signed-out render of every route
<!-- AC:END -->
