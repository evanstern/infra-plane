# Feature Specification: Q&A config and wiring hardening — auth errors, readiness, no fakes in production, docs

**Feature Branch**: `task-26-qa-config-hardening`

**Created**: 2026-12-10

**Status**: Draft

**Input**: TASK-26. Findings F17, F22a, F22b, F26e and F27 of the TASK-13 refactor triage
(`docs/reviews/team-review-gifted-chatelet-d35479-2026-12-10-03-06-34.md`). Runbook
`docs/design/qa-debt-sweep-2026-12-10-runbook.md`, Lane 4. Spec number 022: renumbered after
TASK-28 took 020.

**Operator decision OC-4 (2026-12-10)**: a separate `/readyz` probes the gateway (`GET /models`)
and Akashic (`list_repos`) with a short deadline, cached for 30 s. The container health check
keeps the cheap `/healthz`, so a gateway outage never restarts the container.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A wrong key reads as misconfiguration, not an outage (Priority: P1)

A 401 or 403 from the gateway becomes `Unreachable` (F17), so a bad key looks like a down
gateway.

**Acceptance Scenarios**:

1. **Given** the gateway answers 401 or 403, **Then** the OpenAI adapter throws
   `PortError("Forbidden")` whose message names the status and says the credentials were refused.
   It does not retry.
2. **Given** Akashic refuses the token (HTTP 401 or 403 on connect or on a call), **Then** the
   Akashic adapter throws `PortError("Forbidden")` with the same kind of message.
3. **Given** a turn whose model call is refused, **Then** the turn ends `model-unavailable`, and
   its error message says the gateway refused its credentials and names `IP_LLM_API_KEY`.
4. **Given** any other non-OK status, **Then** behaviour is unchanged (`Unreachable`).
5. **Given** Akashic refuses the token during a turn, **Then** the turn degrades as for any source
   failure: `runQuery` catches it, Akashic is listed under "Could not be reached", and the turn
   continues with the other sources. `/readyz` is where the refusal shows as `unauthorized`.

### User Story 2 - An operator can see whether dependencies are reachable (Priority: P1)

There is no readiness check (F17).

**Acceptance Scenarios**:

1. **Given** `GET /readyz`, **Then** the body is
   `{ ready, checks: { gateway, akashic } }` where each check is `ok`, `unreachable`,
   `unauthorized` or `not-configured`.
2. **Given** every configured dependency is `ok`, **Then** the status is 200; otherwise 503.
   `not-configured` does not count against readiness.
3. **Given** two requests within 30 s, **Then** the dependencies are probed once. **Given**
   concurrent requests on a cold cache, **Then** they share one in-flight probe (single-flight).
4. **Given** a probe that hangs, **Then** `/readyz` answers within its probe deadline (2 s) plus
   a small margin, with `unreachable`.
5. **Given** `/readyz`, **Then** it needs no session, following the `/healthz` precedent, and its
   body holds no URL, host, key or error text.
6. **Given** the real gateway and Akashic (the operator's real-services overlay), **Then**
   `/readyz` reports `ok` for both. If the gateway does not serve `GET /models`, OC-4's probe
   shape goes back to the operator before merge.
7. **Given** the container health check, **Then** it still calls `/healthz` only.

### User Story 3 - Misconfiguration fails at start-up (Priority: P1)

**Acceptance Scenarios**:

1. **Given** `NODE_ENV=production` and `IP_LLM_KIND=fake`, **Then** `loadConfig` refuses with a
   problem naming `IP_LLM_KIND`.
2. **Given** `NODE_ENV=production` and `IP_FAKE_SOURCE` enabled (parsed true, not merely
   present), **Then** `loadConfig` refuses with a
   problem naming `IP_FAKE_SOURCE`.
3. **Given** `IP_LLM_URL` ending in `/chat/completions`, **Then** `loadConfig` refuses with a
   problem saying the value is the API base and the adapter appends `/chat/completions`.
4. **Given** `buildQaPorts`, **Then** every adapter factory is required: there is no fake
   fallback for a missing factory (F22a). `IP_LLM_KIND=fake` keeps selecting the demo model
   outside production.

### User Story 4 - The deploy docs say what operators need (Priority: P2)

**Acceptance Scenarios**:

1. **Given** `docs/deploy.md`, **Then** it states that `IP_LLM_URL` is the API base (for example
   `https://llm.example.internal/v1`) and the adapter appends `/chat/completions`.
2. **Given** `docs/deploy.md`, **Then** it documents `/readyz` beside `/healthz`.
3. **Given** `docs/deploy.md`, **Then** it says `qa.ask` is audited as `succeeded` when the turn is
   accepted, not when the answer finishes (F26e).
4. **Given** `deploy/compose.yaml`, **Then** it passes every Q&A variable `docs/deploy.md` lists
   through to the container, including `IP_QA_JUDGE_MAX_TOKENS` (missing today; the recheck left
   open in Lanes 1 and 2).
5. **Given** `docs/deploy.md`, **Then** it lists the opt-in `IP_TEST_*` gates for the live
   adapter tests (`IP_TEST_LLM_*`, `IP_TEST_AKASHIC_*`, and any others the test files read).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The OpenAI and Akashic adapters MUST map HTTP 401 and 403 to `PortError("Forbidden")`.
- **FR-002**: The Q&A core MUST end a turn whose model call is `Forbidden` as `model-unavailable`
  with a message that names the credentials. No new answer state or event code.
- **FR-003**: Each real adapter MUST export a readiness probe on its concrete type, not on the
  core port: the OpenAI adapter calls `GET <base>/models`; the Akashic adapter calls `list_repos`.
  Each resolves `ok` or throws a `PortError`.
- **FR-004**: `apps/server` MUST serve `GET /readyz` per US2, outside the session guard and the
  store guard, with results cached 30 s and a 2 s probe deadline.
- **FR-005**: `loadConfig` MUST refuse the three misconfigurations in US3.
- **FR-006**: `QaAdapterFactories` fields MUST be required.
- **FR-007**: `docs/deploy.md` and `deploy/compose.yaml` MUST cover US4.
- **FR-009**: `/readyz` probes MUST be single-flight: concurrent requests share one in-flight run.
- **FR-008**: Spec 007's `llm-provider-port.md` and context-source contract get dated notes:
  401/403 map to `Forbidden`.

## Success Criteria *(mandatory)*

- **SC-001**: Adapter tests show 401 and 403 become `Forbidden` (OpenAI stub; Akashic in-process
  MCP server or transport stub).
- **SC-002**: A core test shows a `Forbidden` model call ends `model-unavailable` with the
  credentials message.
- **SC-003**: Server tests cover `/readyz` status codes, the four check values, the cache and the
  hang deadline.
- **SC-004**: Config tests cover the three refusals.
- **SC-005**: `pnpm check` and `bash scripts/check-compose.sh` pass; e2e light and dark pass (the
  demo runs `NODE_ENV=development`, so its fakes stay allowed).

## Assumptions

- The demo compose file sets `NODE_ENV=development` (it does), so refusing fakes in production
  does not affect the demo or e2e.
- `/readyz` reveals only check words; it is safe without a session.
