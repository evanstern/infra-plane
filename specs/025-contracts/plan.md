# Implementation Plan: One contract package: zod schemas and shared error codes

**Branch**: `claude/project-thread-o9bi5v` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/025-contracts/spec.md`

## Summary

Create `packages/contracts` (zod only). Phase 1 puts the error registry and envelope there and
moves every error the API, the MCP server and the Q&A stream emit onto it. Phase 2 moves the
response and stream-event shapes there and makes the web client parse with them. Phase 3 parses
requests at the boundary with shared schemas, tightens the boundary check and amends the
contract documents.

## Technical Context

**Language/Version**: TypeScript 7, Node 26 (ADR-0012)

**Primary Dependencies**: `zod` 4.6.7 (already pinned in three packages; use the same version)

**Storage**: unchanged. No migration.

**Testing**: Vitest per package through Turborepo (spec 024); Playwright e2e in CI

**Project Type**: pnpm and Turborepo monorepo

**Constraints**: the Q&A stream's wire format is unchanged; no stored record is rewritten; error
bodies carry no site data (ADR-0002)

**Scale/Scope**: one new package; about 25 source files touched in `apps/server`, about 8 in
`apps/web/app`, about 5 in `packages/core`

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **I. No site-specific or personal data**: PASS. Fixed default messages; FR-004's unexpected-error
  handler sends a fixed message.
- **II. Ports and adapters**: PASS. `PortErrorCode` stays internal (FR-006). The core gains one
  allowed import, the zod-only contract package, as ADR-0021 decides; FR-014 enforces it.
- **III. Gate every write at the tool**: PASS. Refusals are renamed, not relaxed. Audit entries
  are written exactly as before.
- **IV. Cite or abstain**: PASS. Citation shapes move; their fields and checks do not change.
- **V. Vertical slices, done in full**: PASS. Code, tests and contract documents in one PR.
- **ADRs**: implements ADR-0021. ADR-0005 and ADR-0012 hold.

Post-design re-check: PASS.

## Design

### Package layout

```
packages/contracts/
  package.json        name @infra-plane/contracts; exports with the @infra-plane/source condition,
                      like packages/core; scripts build, typecheck, test, lint (spec 024)
  tsconfig.json, tsconfig.test.json, vitest.config.ts   copied from a sibling library package
  src/
    index.ts
    errors.ts         registry, envelope, helpers
    qa.ts             Q&A enums, citation and sentence views, stream events
    plans.ts          plan statuses and actions, plan views, plan requests
    inventory.ts      inventory, snapshot and task-log views
    audit.ts          audit entry view, audit query
    agent-keys.ts     agent-key views and requests
    actor.ts          actor kinds and the actor shape
  test/
```

Add the package to the root `tsconfig.json` references and as a `workspace:*` dependency of
`packages/core`, `apps/server` and `apps/web`.

### Errors (`errors.ts`)

```ts
export const ERROR_CODES = { "unauthenticated": { status: 401, retryable: false, message: "…" }, … } as const;
export const errorCodeSchema = z.enum(Object.keys(ERROR_CODES) as [ErrorCode, ...ErrorCode[]]);
export type ErrorCode = keyof typeof ERROR_CODES;
export const errorEnvelopeSchema = z.object({
  error: z.object({ code: errorCodeSchema, message: z.string(), details: z.unknown().optional() }),
});
export const errorEnvelope = (code: ErrorCode, message?: string, details?: unknown) => …;
export const statusOf = (code: ErrorCode) => ERROR_CODES[code].status;
```

The table in spec.md is the content. Default messages are short, fixed English sentences.

### Core

- `GateError["code"]` and `QaErrorCode` become `Extract<ErrorCode, …>` unions with the kebab-case
  spellings. Every `new GateError("stale_version", …)` and the like is renamed. Search the whole
  repository (source, tests, e2e, scripts, specs' contract documents) for each old spelling.
- Before renaming, search the record schemas and the store adapters for any field that persists
  a refusal code. If one exists, stop and report.
- `LEVEL3_VERDICTS`, `LEVEL3_REASONS`, `LEVEL3_STATES`, `ABSTAIN_REASONS`, `ANSWER_STATES`,
  `PLAN_STATUSES`, `PLAN_ACTIONS` and the actor schema move to the contract package. The core
  re-exports them from its index so adapter packages keep compiling without edits.

### API (`apps/server/src`)

- One helper `sendError(c, code, message?, details?)` builds the envelope and sets the registry
  status. `STATUS_OF` and `QA_STATUS` in `api/audited.ts` are deleted; the registry is the map.
- One function maps an escaped `PortError` to a registry code: `Unreachable` to `unreachable`,
  `NotFound` to `not-found`, `Forbidden` to `forbidden`, `Invalid` to `bad-input`, `Conflict`,
  `Exists` and `VersionConflict` to `stale-version`, `Unsupported` to `unsupported`. Routes that
  already translate a port error into a gate refusal keep doing so.
- Hono's `onError` answers 500 `internal` with the default message and logs the cause as today.
  `notFound` answers `not-found`.
- Auth: 401 `unauthenticated`; CSRF 403 `csrf-failed`; the sign-in callback's 502 is
  `sign-in-failed`; its 400 is `bad-input`. The store guard answers `store-unavailable`.
- The web SSR handler's own 404 and 503 JSON bodies (`web.ts`) use `not-found` and
  `store-unavailable` or `internal`, whichever matches the existing condition.
- The Q&A route's stream `error` event takes its `code` type from the registry.
- Requests (Phase 3): one helper parses `c.req.json()`, `c.req.param()` and `c.req.query()` with
  a contract schema and answers 400 `bad-input` with the zod issues in `details` (paths and
  messages only, never input values).
- Responses: each `c.json(body)` on a success path is written `c.json(body satisfies XxxResponse)`.

### MCP (`apps/server/src/mcp`)

- `toolError(code, message)` returns `isError: true`, the same text content as today, and
  `structuredContent: { error: { code, message } }`.
- A gate or Q&A refusal reports its code. An escaped `PortError` uses a mapping function of the
  MCP server's own (FR-006), which may delegate to a shared pure mapping exported by the
  contract package if both surfaces map identically.
- Tool input schemas that match an API request schema import it from the contract package and
  add `.describe` text at the tool.

### Web (`apps/web/app/lib`)

- `request(path, csrf, schema, init?)` parses the success body with `schema`. On a non-2xx it
  parses the body with `errorEnvelopeSchema`; `ApiError.code` is the envelope's code, or null if
  the body does not parse. A success body that fails its schema throws
  `ApiError(…, status, "internal")`.
- Interfaces in `api.ts` become `export type X = z.infer<typeof xSchema>` re-exported from the
  contract package, so component imports change path only where needed.
- `qa-stream.ts`: the event union and view types are imported from the contract package. The
  parser validates `data` with the schema for the frame's event name and drops a frame that
  fails. The reducer is unchanged apart from types. The duplicate error-body reader at the end of
  the file uses the same envelope reader as `request`.
- Call sites that compare a code (`turn_limit`, `turn_running`, `stale_version`, `drift`,
  `invalid`) use the kebab-case spelling.

### Boundary check

`scripts/check-boundaries.mjs`: the core's forbidden list exempts `@infra-plane/contracts`. A new
block checks `packages/contracts`: its `package.json` declares no dependency but `zod`, and no
source or test file imports anything but `zod`, `vitest` (tests only) and relative paths. Update
the `//#boundaries` inputs in `turbo.json` to include `packages/contracts/**`.

### Documents

Amend `specs/007-cited-qa/contracts/qa-surfaces.md` and
`specs/001-vm-lifecycle/contracts/agent-tools.md`: the envelope, the renamed codes, the 400 for
`bad-input`. Do not edit any ADR.

## Tests

- `packages/contracts/test`: every registry code has a status, a flag and a message; the
  envelope round-trips; each stream-event schema accepts a recorded example and rejects a
  malformed one.
- `apps/server/test`: one table-driven test drives each failing path listed in FR-004 and parses
  the body with `errorEnvelopeSchema`; request-parsing tests per route with input (Phase 3).
- `apps/web/test`: `request` reads the envelope; a mismatched success body throws `internal`;
  the stream parser drops an invalid frame.
- Existing tests that assert an old code or body are updated, never deleted.

## Out of scope

- The UI message stream protocol (TASK-35). Moving UI components (TASK-33). Splitting the server
  (TASK-34).
