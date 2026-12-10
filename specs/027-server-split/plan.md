# Implementation Plan: Split the server into api, mcp and a composition root

**Branch**: `claude/project-thread-o9bi5v` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/027-server-split/spec.md`

## Summary

Create `apps/api` and `apps/mcp`. Move the API routes, auth and session code into the first and
the MCP server and tools into the second, with `git mv`. Give each its own narrow services
interface. Leave `apps/server` as the composition root that builds everything and mounts the
handlers. Extend the boundary check. Change no behaviour.

## Technical Context

**Language/Version**: TypeScript 7, Node 26, Hono 5, MCP TypeScript SDK (versions as pinned)

**Primary Dependencies**: none new; dependencies move between manifests at the same versions

**Testing**: Vitest per package through Turborepo; Playwright e2e in CI

**Constraints**: one process, one image; no behaviour change; no app imports an adapter

**Scale/Scope**: about 20 source files moved, 3 manifests, the `Dockerfile` copy list, the
boundary script

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **I. No site-specific or personal data**: PASS. Moves only.
- **II. Ports and adapters**: PASS, strengthened. The surfaces can no longer reach an adapter.
- **III. Gate every write at the tool**: PASS. The audited route and tool wrappers move unchanged.
- **IV. Cite or abstain**: N/A.
- **V. Vertical slices, done in full**: PASS. One PR.
- **ADRs**: implements ADR-0020 items 2 to 4. ADR-0012 item 2 and ADR-0014 hold.

Post-design re-check: PASS.

## Design

### Before anything moves

Record per-package test counts and run `pnpm check --continue` to confirm the baseline.

### What goes where

| From `apps/server/src`                         | To                         |
| ---------------------------------------------- | -------------------------- |
| `api/*` (routes, `audited`, `input`, `sse`)    | `apps/api/src/routes/*` or kept as `apps/api/src/api/*`; keep file names |
| `auth/routes.ts`, `auth/session.ts`            | `apps/api/src/auth/*`      |
| `errors.ts`                                    | `apps/api/src/errors.ts`   |
| `mcp/server.ts`, `mcp/tools/*`                 | `apps/mcp/src/*`           |
| `app.ts`, `config.ts`, `dev.ts`, `drain.ts`, `index.ts`, `qa-wiring.ts`, `readiness.ts`, `record-types.ts`, `web.ts`, `web-context.ts`, `middleware/store-guard.ts`, `env.ts` | stay in `apps/server/src` |

If a staying file is used by a moving file, resolve it by FR-004: pass the value in through the
app's services interface or factory options. Do not move wiring into an app to make an import
work.

### Services interfaces (FR-004)

- `apps/api/src/env.ts` declares `ApiServices` (exactly the members the routes and auth code
  read) and `ApiEnv` (the Hono variables: `services`, `session`, and `sessionLookup` if auth code
  reads it). Where API code reads configuration, `ApiServices` carries a narrow `config` type
  listing only the fields read; the server's `Config` satisfies it structurally.
- `apps/mcp/src/env.ts` declares `McpServices` and `McpEnv` the same way.
- `apps/server/src/env.ts` keeps `AppDeps` and `AppServices`; `AppServices` must be assignable to
  both `ApiServices` and `McpServices` (assert it with a type-level check in the server).
- The MCP server needs the session cookie's name to refuse a session cookie. Take it as a
  factory option (`sessionCookieName`); the server passes the API's exported constant.

### Handlers

- `@infra-plane/api` exports:
  - `createApiApp(services)`: a Hono app with service injection, the agent-key refusal, the
    session and CSRF checks, the six route groups and the `/api` not-found handler, mounted by
    the server at `/api`. Paths inside are relative to the mount.
  - `createAuthApp(services)`: the auth routes, mounted at `/auth`.
  - `createSessionManager`, `requireSession`, `requireCsrf`, `SESSION_COOKIE`, `operatorActor`
    and the session types, `sendError`, `onError`, `notFound`, and the service and env types the
    server needs.
- `@infra-plane/mcp` exports `createMcpHandler(services, options)`, mounted at `/mcp` with
  `app.all`.
- `apps/server/src/app.ts` keeps `createApp`, `buildDomainServices` and `buildQaService`. It
  builds `services`, sets the root `onError` and `notFound`, health, readiness, the store guard,
  then mounts the three handlers and the web. The observable middleware order must equal today's
  (spec Edge Cases). The audit entry written for an agent key on `/api` records
  `${method} ${path}` with the full path, as today; check `c.req.path` inside a mounted sub-app
  still gives the full path and keep the recorded string identical.
- Service injection today is one root middleware (`c.set("services", services)`). After the
  split, each sub-app sets its own; the root keeps setting it for the web mount and the guard.

### Packages

- `apps/api/package.json`: `@infra-plane/api`, exports with the `@infra-plane/source` condition
  like `packages/core`; dependencies `@infra-plane/core`, `@infra-plane/contracts`, `hono`, `zod`
  and whatever else the moved files import (same versions as the server's manifest). Scripts as
  in a library package. The same for `apps/mcp` with the MCP SDK.
- `apps/server/package.json` gains `@infra-plane/api` and `@infra-plane/mcp` and drops
  dependencies only the moved code used.
- Root `tsconfig.json` references both; `apps/server/tsconfig.json` references them as it
  references `packages/core`.
- `turbo.json` needs no new task, unless a boundary input list names `apps/server/src` paths.

### Boundary check (FR-007)

Add a block per app to `scripts/check-boundaries.mjs`. Allowed workspace imports for `apps/api`
and `apps/mcp`: `@infra-plane/core`, `@infra-plane/contracts`, and the `@infra-plane/config`
devDependency. Forbidden: every adapter package, `@infra-plane/api` from mcp, `@infra-plane/mcp`
from api, `@infra-plane/server`, `@infra-plane/web`, `@infra-plane/ui`. Test files follow the
same rule, so a test that needs fakes stays in `apps/server/test`. Update the `//#boundaries`
inputs in `turbo.json`.

### Image, scripts, docs

- `Dockerfile`: add `apps/api/dist` and `apps/mcp/dist` to the copy list (or generalise the
  `apps/server/dist` entry to `apps/*/dist` if every app with a `dist` should be copied; say
  which). The `CMD` is unchanged.
- `scripts/demo-*.mjs`, `package.json` `dev`, `docs/deploy.md`, `deploy/*`: update any path that
  names a moved file. Do not change behaviour or wording otherwise.
- Comments that name `apps/server/src/api/...` or `apps/server/src/mcp/...` in source and in
  current docs are updated by search. Historical documents (`specs/0*`, `docs/reviews`,
  `docs/design/*runbook*`, ADRs) are not edited.

## Out of scope

- The UI message stream protocol (TASK-35). Any route, tool or schema change.
- Running api, mcp or web as separate processes.
