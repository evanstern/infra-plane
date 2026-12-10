# Feature Specification: Signed-out visitors see the sign-in card, not a 401 error

**Feature Branch**: `task-29-signed-out-loaders`

**Created**: 2026-12-10

**Status**: Draft

**Input**: TASK-29. Found on the first production deploy: a signed-out GET of `/` renders the root
ErrorBoundary ("Request failed (401): sign-in required") instead of the Sign in card.

## Cause

No route under `apps/web/app/routes` has a server `loader`. Six routes have a `clientLoader` with
`hydrate = true`: `inventory`, `vms.$vmid`, `plans`, `plans.$id`, `audit`, `conversations`. The
server render is correct: the root loader returns `operator: null`, and `App` renders the Sign in
card. After hydration, the browser runs the matched route's `clientLoader`. It calls the API, the
API answers 401 from `requireSession`, `request()` throws `ApiError`, and the error bubbles to the
root ErrorBoundary. The demo stack hides the bug only when a test signs in first.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A signed-out visitor sees the Sign in card on every page (Priority: P1)

**Acceptance Scenarios**:

1. **Given** no session cookie, **When** the visitor opens `/` or any route in
   `apps/web/app/routes.ts`, **Then** the page shows the Sign in card after hydration settles.
2. **Given** the same visit, **Then** the page never shows "Something went wrong".

### User Story 2 - A session that ends while the app is open shows the Sign in card (Priority: P2)

The root loader does not re-run on every client navigation. A route can therefore receive a 401
while the shell still shows the old operator.

**Acceptance Scenarios**:

1. **Given** a route's `clientLoader` gets a 401, **Then** the route renders the Sign in card
   inside the shell, not the error boundary.
2. **Given** any other API error, **Then** behaviour is unchanged: the error reaches the boundary.

## Requirements *(mandatory)*

- **FR-001**: Every `clientLoader` under `apps/web/app/routes` treats a 401 `ApiError` as signed
  out and returns a signed-out marker. It never throws on 401.
- **FR-002**: `request()` stays unchanged. Mutations share it, and `plans.$id.tsx` branches on
  `ApiError` codes.
- **FR-003**: One Sign in card component serves the root `App` and every route.
- **FR-004**: Playwright e2e covers a signed-out visit of all ten entries in `routes.ts`.

## Decision: signed-out marker, not a redirect

The operator allowed either a marker or `redirect('/auth/sign-in')`. The marker wins:

- `/auth/sign-in` is a server route, not a React Router route. A plain `redirect()` from a
  `clientLoader` navigates client-side and never reaches it; it would need `redirectDocument`.
- Sign-out redirects to `/` when the provider has no end-session URL. If `/` redirected to
  sign-in, a live provider session would sign the operator straight back in.
- The Sign in card already exists and is the designed signed-out view.

## Success Criteria *(mandatory)*

- **SC-001**: The new e2e spec fails on `origin/main` and passes on this branch.
- **SC-002**: `pnpm check` passes.
