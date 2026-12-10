# Feature Specification: One contract package: zod schemas and shared error codes

**Feature Branch**: `claude/project-thread-o9bi5v` (runbook OC-1)

**Created**: 2026-12-10

**Status**: Draft

**Input**: Backlog TASK-32 and ADR-0021. Wire shapes are declared more than once today. The web
app re-declares the API's response types by hand (`apps/web/app/lib/api.ts`) and the Q&A stream's
event types by hand (`apps/web/app/lib/qa-stream.ts`, "mirrors core's `Level3Reason`"). Errors
use three vocabularies: `PortErrorCode` inside the ports, snake_case refusal codes from the write
gate and the Q&A service returned as `{ error: <code>, message }`, and free-text
`{ error: "<sentence>" }` bodies from auth, middleware and the agent-key routes. The Q&A stream's
`error` event has its own two codes. ADR-0021 puts every wire shape and one error-code registry
in `packages/contracts`.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Every error carries one registry code in one envelope (Priority: P1)

An operator's browser, or an agent over MCP, receives an error. Its code comes from one
registry, and its HTTP body has one shape.

**Why this priority**: clients branch on error codes. One registry is what the other stories and
TASK-35 build on.

**Independent Test**: call each failing path of the API; every non-2xx JSON body parses with the
contract package's error-envelope schema, and its status equals the registry's status for its
code.

**Acceptance Scenarios**:

1. **Given** any API route, **When** it answers with a 4xx or 5xx JSON body, **Then** the body is
   `{ "error": { "code": <registry code>, "message": <string> } }`, with an optional `details`.
2. **Given** a write-gate or Q&A refusal, **When** the API or an MCP tool reports it, **Then**
   both surfaces report the same registry code.
3. **Given** the Q&A stream fails mid-answer, **When** the `error` event is sent, **Then** its
   `code` is a registry code.
4. **Given** the web app receives an error, **When** `ApiError` is built, **Then** its `code` is
   read from the envelope and the screens that branch on a code still behave as before.

---

### User Story 2 - Wire shapes are declared once (Priority: P1)

A contributor changes a response field. They change one schema in `packages/contracts`; the API,
the MCP tools and the web client all see the change through their types, and the web client
rejects a response that does not match.

**Independent Test**: no interface in `apps/web/app/lib` re-declares an API response or a stream
event. Changing a field's type in a contract schema makes `pnpm check` fail in every consumer
that uses the field.

**Acceptance Scenarios**:

1. **Given** an API response, **When** the web client receives it, **Then** it is parsed with the
   contract schema for that endpoint, and a mismatch throws an `ApiError` with code `internal`.
2. **Given** a Q&A stream event, **When** the web client receives it, **Then** it is parsed with
   the contract schema for that event type; an event that fails to parse is dropped, as an
   unknown event is today.
3. **Given** the level-3 reasons, the abstain reasons and the other enums the stream carries,
   **When** they are needed in the core, the API or the web, **Then** they are imported from the
   contract package.

---

### User Story 3 - Requests are parsed at the boundary with the same schemas (Priority: P2)

A request with a malformed body, parameter or query never reaches an application operation.

**Independent Test**: for each route that takes input, a malformed request returns `bad-input`
with status 400 and the operation is not called.

**Acceptance Scenarios**:

1. **Given** an API route that takes a body, a path parameter or a query, **When** the input
   fails its contract schema, **Then** the route answers 400 `bad-input` before any operation
   runs.
2. **Given** an MCP tool whose input is the same shape as an API route's, **When** both are
   defined, **Then** they use the same contract schema.

### Edge Cases

- A response body that is not JSON still produces an `ApiError` carrying the HTTP status, with a
  null code, as today.
- The signed-out path keeps working: a 401 has code `unauthenticated`, and route loaders still
  turn any 401 into the sign-in card (spec 023).
- An unexpected exception answers 500 `internal` with a fixed message. No stack, path, host name
  or other site value appears in any error body (ADR-0002).
- Stored records are not rewritten. If any persisted record holds one of the renamed codes, the
  implementer stops and reports it; this spec assumes none does.
- The MCP `unauthenticated` tool error keeps its text.
- The Q&A stream's event names, order and payload fields do not change in this task (TASK-35
  changes the wire format).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: A new workspace package `@infra-plane/contracts` MUST exist. Its only runtime
  dependency is `zod`. It imports no other workspace package.
- **FR-002**: The package MUST export the error registry: a zod enum of the codes in the table
  below, and for each code its HTTP status, its retryable flag and a default message.
- **FR-003**: The package MUST export the error-envelope schema
  `{ error: { code, message, details? } }` and a helper that builds an envelope from a code.
- **FR-004**: Every JSON error body the HTTP server sends MUST be an envelope whose status is the
  registry's status for its code. This includes auth, CSRF, the store guard, the not-found
  handler, the agent-key routes and the unexpected-error handler.
- **FR-005**: The write gate's and the Q&A service's refusal codes MUST be the registry's
  spellings. Their code types MUST be derived from the registry type, so a code outside the
  registry fails to compile.
- **FR-006**: `PortErrorCode` MUST stay as it is. The API and the MCP server each map a
  `PortError` that escapes an operation to a registry code in one function per surface.
- **FR-007**: MCP tool errors MUST carry the registry code. The text content stays human
  readable; the code is added as structured content `{ error: { code, message } }`.
- **FR-008**: The Q&A stream's `error` event MUST use registry codes (`model-unavailable`,
  `internal`).
- **FR-009**: The package MUST export a zod schema for every API response body, every Q&A stream
  event, and the enums they carry (level-3 verdicts and reasons, abstain reasons, answer states,
  plan statuses and actions, actor kinds). Types are inferred from the schemas.
- **FR-010**: `packages/core` MUST import those enums and shared shapes from the contract package
  instead of declaring them. A core schema for a stored record may compose contract schemas.
- **FR-011**: The web client MUST parse every API response and every stream event with the
  contract schema, and MUST NOT declare an interface that duplicates one.
- **FR-012**: Every API route that takes a body, a path parameter or a query MUST parse it with a
  contract schema before calling an operation, and answer 400 `bad-input` on failure.
- **FR-013**: MCP tool input schemas that describe the same input as an API route MUST be the
  same contract schema. Tool descriptions (`.describe`) may be added at the tool.
- **FR-014**: `scripts/check-boundaries.mjs` MUST allow the core to import
  `@infra-plane/contracts` and nothing else from the workspace, MUST still forbid every adapter
  and vendor SDK, and MUST fail if the contract package depends on or imports anything but `zod`.
- **FR-015**: The contract documents MUST match the code: `specs/007-cited-qa/contracts/qa-surfaces.md`
  and `specs/001-vm-lifecycle/contracts/agent-tools.md` are amended for the envelope and the
  renamed codes.

### Error registry (operator-approved list, 2026-12-10)

| Code                | Status | Retryable | Replaces                                              |
| ------------------- | ------ | --------- | ----------------------------------------------------- |
| `unauthenticated`   | 401    | no        | "sign-in required", agent key on `/api`               |
| `csrf-failed`       | 403    | no        | "CSRF check failed"                                   |
| `not-operator`      | 403    | no        | `not_operator`                                        |
| `forbidden`         | 403    | no        | Q&A `forbidden`                                       |
| `not-found`         | 404    | no        | `not_found` (gate and Q&A), "not found", "no such agent key" |
| `bad-input`         | 400    | no        | `bad_input` (gate, was 422; Q&A, was 400), agent-key 400 |
| `unsupported`       | 422    | no        | `unsupported`                                         |
| `precheck-failed`   | 422    | no        | `precheck_failed`                                     |
| `not-pending`       | 409    | no        | `not_pending`                                         |
| `stale-version`     | 409    | no        | `stale_version`                                       |
| `not-approved`      | 409    | no        | `not_approved`                                        |
| `rejected`          | 409    | no        | `rejected`                                            |
| `expired`           | 409    | no        | `expired`                                             |
| `invalid`           | 409    | no        | `invalid`                                             |
| `already-claimed`   | 409    | no        | `already_claimed`                                     |
| `already-applied`   | 409    | no        | `already_applied`                                     |
| `drift`             | 409    | no        | `drift`                                               |
| `turn-limit`        | 409    | no        | `turn_limit`                                          |
| `turn-running`      | 409    | yes       | `turn_running`                                        |
| `sign-in-failed`    | 502    | no        | the identity provider's refusal at sign-in            |
| `unreachable`       | 503    | yes       | `unreachable`                                         |
| `store-unavailable` | 503    | yes       | "record store unavailable"                            |
| `model-unavailable` | 503    | yes       | the stream's `model-unavailable`                      |
| `internal`          | 500    | no        | the stream's `internal`, any unexpected failure       |

One status changes: the gate's `bad-input` moves from 422 to 400.

### Key Entities

- **Error code**: a registry entry with a status, a retryable flag and a default message.
- **Error envelope**: the one JSON shape of an error body.

## Success Criteria *(mandatory)*

- **SC-001**: `pnpm check` and the `e2e` job pass in CI.
- **SC-002**: A test enumerates the API's failing paths and parses every error body with the
  envelope schema; a test asserts each registry code's status.
- **SC-003**: `grep` finds no snake_case refusal code and no `{ error: "<sentence>" }` body left
  in `apps/` or `packages/` source, and no response or stream-event interface left in
  `apps/web/app/lib`.
- **SC-004**: The boundary check fails when the contract package imports a workspace package or
  a dependency other than `zod`, and when the core imports an adapter (both proven with
  deliberate faults, not committed).
- **SC-005**: No test is deleted or skipped. Tests that asserted an old code or body are updated
  to the new one, and the final report lists them.

## Assumptions

- The only clients of the HTTP API are this repository's web app and its demo and e2e scripts.
  MCP agents read tool errors as text; the added structured code does not break them.
- No stored record persists a refusal code (to be confirmed by the implementer; see Edge Cases).
- Outgoing API responses are checked by type (`satisfies` against the inferred type), not parsed
  at run time on the server; the web client parses them.
