# Feature Specification: Split the server into api, mcp and a composition root

**Feature Branch**: `claude/project-thread-o9bi5v` (runbook OC-1)

**Created**: 2026-12-10

**Status**: Draft

**Input**: Backlog TASK-34 and ADR-0020 items 2 to 4. `apps/server` holds the HTTP API, the auth
routes, the MCP endpoint and its tools, the configuration, the adapter wiring and start-up in one
package. Nothing stops an API route from importing an adapter, or the MCP tools from importing an
API module. ADR-0020 makes `apps/api` and `apps/mcp` workspace packages that each export a
request handler, and leaves `apps/server` as the composition root that builds the adapters and
mounts api, mcp and web in one process. The operator chose one process and one image.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Three packages, one process, same behaviour (Priority: P1)

An operator and an agent use the deployed system. Every URL, response, tool, cookie, header and
log line is what it was. A contributor finds the API in `apps/api`, the MCP surface in `apps/mcp`
and the wiring in `apps/server`.

**Why this priority**: TASK-35 changes the Q&A endpoint inside `apps/api`. The split must be
proven behaviour-neutral first.

**Independent Test**: the server's integration tests pass unchanged; the e2e suite passes
unchanged in CI; the image starts with `node apps/server/dist/index.js`.

**Acceptance Scenarios**:

1. **Given** the composed app, **When** the existing integration tests in `apps/server/test`
   run, **Then** they pass with no change to an assertion.
2. **Given** the container image built from the `Dockerfile`, **When** it starts, **Then** the
   demo stack comes up and the e2e suite passes with the e2e specs unchanged.
3. **Given** `apps/server/src`, **When** it is read, **Then** it holds configuration, adapter
   construction, start-up, shutdown, health and readiness, the store guard and the web mount, and
   no API route, auth route or MCP tool.

---

### User Story 2 - The boundaries are enforced (Priority: P1)

A contributor cannot make an API route depend on an adapter, or the MCP surface depend on the
API, without the check failing.

**Independent Test**: a deliberate import of an adapter package in `apps/api`, of
`@infra-plane/api` in `apps/mcp`, and of `@infra-plane/server` in either, each makes
`pnpm check` fail.

**Acceptance Scenarios**:

1. **Given** `apps/api` or `apps/mcp`, **When** a source file imports an adapter package, the
   other app, the server or the web app, **Then** the boundary check fails.
2. **Given** `apps/api` and `apps/mcp`, **When** their manifests are read, **Then** they depend
   on `@infra-plane/core`, `@infra-plane/contracts` and their own vendor libraries only.

### Edge Cases

- Middleware order is unchanged: service injection, health and readiness, the store guard, then
  for `/api/*` the agent-key refusal, the session check and the CSRF check, then routes.
- The session cookie's name, attributes and lifetime are unchanged. The web pages' session lookup
  (`web-context.ts`) still works and still memoises per request.
- The MCP endpoint still refuses a session cookie, still requires an agent key, and still audits
  every call exactly as before.
- Graceful shutdown still drains Q&A judges and open streams (spec 014).
- `pnpm dev`, the `demo:*` scripts and the test harness keep working.
- Each app receives the services it needs from the composition root. Neither constructs an
  adapter or reads the environment.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A workspace package `@infra-plane/api` under `apps/api` MUST hold the HTTP API
  routes, their input and error helpers, the auth routes and the session manager. It MUST export
  factories that return request handlers (Hono apps) for the `/api` and `/auth` surfaces, and
  the session helpers the composition root needs.
- **FR-002**: A workspace package `@infra-plane/mcp` under `apps/mcp` MUST hold the MCP server
  and its tools. It MUST export a factory that returns the request handler for `/mcp`.
- **FR-003**: `apps/server` MUST be the composition root: configuration, adapter construction,
  domain service construction, start-up and recovery, shutdown, health, readiness, the store
  guard, the web mount, and mounting the api, auth and mcp handlers at their current paths.
- **FR-004**: Each app MUST declare the services it needs as its own interface. The composition
  root's services object satisfies both. Neither app imports the other, the server, the web app
  or any adapter package.
- **FR-005**: No URL, method, status, body, header, cookie, tool name, tool schema, audit entry
  or log line changes.
- **FR-006**: One process and one image (ADR-0012 item 2, ADR-0020 item 3). The image MUST still
  start with `node apps/server/dist/index.js`. The API stays on Hono.
- **FR-007**: `scripts/check-boundaries.mjs` MUST enforce FR-004 for both apps, in manifests and
  in source imports.
- **FR-008**: Both new packages MUST declare `build`, `typecheck`, `test` and `lint` scripts,
  extend `@infra-plane/config`, and be referenced from the root `tsconfig.json`.
- **FR-009**: No test is deleted, skipped or weakened. Tests that drive the composed app stay in
  `apps/server/test`. A test whose only subject is a module that moves, and that needs no
  adapter, moves with it.
- **FR-010**: Source moves use `git mv`. File names and export names are kept unless a rename is
  needed to satisfy FR-004; every rename is listed in the final report.

### Key Entities

None.

## Success Criteria *(mandatory)*

- **SC-001**: `pnpm check` and the `e2e` job pass in CI, with e2e specs and the assertions of
  every existing test unchanged.
- **SC-002**: Test totals are unchanged in sum; per-package counts before and after are in the
  final report.
- **SC-003**: The three deliberate faults of User Story 2 each make the boundary check exit
  nonzero (not committed).
- **SC-004**: `git diff` against `main` for moved source files shows only import-path changes
  and the changes FR-004 requires (the final report lists every other change, with its reason).

## Assumptions

- Hono sub-apps mounted with `route()` keep path and middleware semantics.
- The Q&A stream emitter stays where it is inside the API's Q&A route; TASK-35 changes it.
