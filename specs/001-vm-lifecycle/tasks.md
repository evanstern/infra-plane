# Tasks: VM inventory and lifecycle actions

**Input**: Design documents from `specs/001-vm-lifecycle/`

**Prerequisites**: [plan.md](plan.md), [spec.md](spec.md), [research.md](research.md),
[data-model.md](data-model.md), [contracts/](contracts/), [quickstart.md](quickstart.md)

**Tests**: The constitution requires contract tests for every port and adapter (Principle II),
and plan/approve/apply tests for every write tool (Principle III). They are listed first in
each phase and MUST fail before the implementation they cover exists.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task).
- **[Story]**: the user story a task serves (US1–US5).
- Paths are relative to the repository root.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: the workspace, tooling and CI that every later task builds on.

- [x] T001 Create the pnpm workspace: root `package.json` (`packageManager` pnpm 12, `engines.node` >=26), `pnpm-workspace.yaml` listing `packages/*` and `apps/*`, and `.nvmrc` (26)
- [x] T002 Add root TypeScript 7 config `tsconfig.base.json` (strict, `moduleResolution: bundler`, `verbatimModuleSyntax`) and a solution `tsconfig.json` referencing every package
- [x] T003 [P] Add Biome config `biome.json` (lint and format; Tailwind directives on) and root scripts `lint`, `typecheck`, `test`, `check` in `package.json`
- [x] T004 [P] Add Vitest 5 workspace config `vitest.workspace.ts` with per-package projects
- [x] T005 [P] Scaffold empty packages with `package.json`, `tsconfig.json` and `src/index.ts`: `packages/core`, `packages/hypervisor-proxmox`, `packages/hypervisor-fake`, `packages/store-postgres`, `packages/store-memory`, `packages/identity-oidc`, `packages/identity-fake`, `apps/server`, `apps/web`
- [x] T006 Write `scripts/check-boundaries.mjs`: fail when `packages/core` declares or imports any adapter package or vendor SDK (`pg`, `kysely`, `openid-client`, `hono`, `@modelcontextprotocol/*`, `react*`); wire it into `pnpm check`
- [x] T007 Add CI workflow `.github/workflows/ci.yml` running `pnpm install --frozen-lockfile` and `pnpm check` on Node 26 (pinned action SHAs, `permissions: contents: read`)
- [x] T008 [P] Update `.gitignore` for `node_modules/`, `dist/`, `build/`, `.react-router/`, `coverage/`, `playwright-report/`

**Checkpoint**: `pnpm check` runs green on an empty workspace; the boundary check fails on a deliberate bad import.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: ports, the record store, identity, audit, the server shell and the UI shell. No user
story can start before this phase is done.

### Ports and contract suites (tests first)

- [x] T009 [P] Define the hypervisor port types and typed errors (`Unreachable`, `NotFound`, `Forbidden`, `Conflict`, `Invalid`) in `packages/core/src/ports/hypervisor.ts` per `contracts/hypervisor-port.md`
- [x] T010 [P] Define the record-store port (`capabilities`, `put`, `get`, `query`, `append`, `transact`, `compareAndSet`, `export`, `import`) in `packages/core/src/ports/record-store.ts` per `contracts/record-store-port.md`
- [x] T011 [P] Define the identity port (`beginSignIn`, `completeSignIn`, `isOperator`, `signOutUrl`, `capabilities`) in `packages/core/src/ports/identity.ts` per `contracts/identity-port.md`
- [x] T012 [P] Write the record-store contract suite (cases 1–8 of `contracts/record-store-port.md`) as an exported function taking an adapter factory in `packages/core/test/contract/record-store.contract.ts`
- [x] T013 [P] Write the hypervisor contract suite (cases 1–9 of `contracts/hypervisor-port.md`) in `packages/core/test/contract/hypervisor.contract.ts`
- [x] T014 [P] Write the identity contract suite (cases 1–4 of `contracts/identity-port.md`) in `packages/core/test/contract/identity.contract.ts`

### Record store adapters

- [x] T015 [P] Implement the in-memory record store and run the record-store contract suite against it in `packages/store-memory/src/index.ts` and `packages/store-memory/test/contract.test.ts`
- [x] T016 Write PostgreSQL migrations for `plans`, `approvals`, `audit_entries`, `sessions`, `agent_keys`, `target_counters` (with `version` columns and append-only audit enforced by a trigger that rejects UPDATE and DELETE) in `packages/store-postgres/migrations/0001_init.sql`
- [x] T017 Implement the PostgreSQL record store with Kysely over `pg`, including `append` under `pg_advisory_xact_lock` and `compareAndSet` on `version`, in `packages/store-postgres/src/index.ts`
- [x] T018 Run the record-store contract suite against PostgreSQL via Testcontainers in `packages/store-postgres/test/contract.test.ts`
- [x] T019 Implement the start-up migration runner (stops start-up on failure) in `packages/store-postgres/src/migrate.ts`

### Domain primitives

- [x] T020 [P] Unit-test then implement URN ids (`urn:infra-plane:<type>:<uuidv7>`) in `packages/core/src/domain/ids.ts` and `packages/core/test/ids.test.ts`
- [x] T021 [P] Unit-test then implement argument redaction (secret key list replaced with `"[redacted]"`) in `packages/core/src/domain/redact.ts` and `packages/core/test/redact.test.ts`
- [x] T022 Unit-test then implement the audit chain: canonical JSON (sorted keys), SHA-256 `hash` over fields plus `prevHash`, genesis value, and `verifyChain` reporting the first broken `seq` in `packages/core/src/domain/audit.ts` and `packages/core/test/audit.test.ts`
- [x] T023 Implement the audit service (`record(actor, surface, tool, target, args, planId, outcome, reason)` via `append`) in `packages/core/src/app/audit-service.ts`; test 50 concurrent appends keep the chain intact in `packages/core/test/audit-service.test.ts`
- [x] T024 Implement the start-up ownership check: refuse to start when `plan`, `approval` and `target-counter` have different owners, or an owner lacks a required capability, in `packages/core/src/app/startup-checks.ts` with tests in `packages/core/test/startup-checks.test.ts`

### Identity

- [x] T025 [P] Implement the fake OIDC issuer (discovery, JWKS, authorize, token; fixed users `operator@example.internal` in group `infra-plane-operators`, `viewer@example.internal` in no group) in `packages/identity-fake/src/issuer.ts`; record in the PR whether it uses `oidc-provider` or is hand-written (research R9)
- [x] T026 Implement the OIDC adapter with `openid-client` 6 (authorization code + PKCE, state and nonce in a signed short-lived cookie, operator rule from `IP_OIDC_OPERATOR_GROUP` / `IP_OIDC_OPERATOR_SUBJECTS`) in `packages/identity-oidc/src/index.ts`
- [x] T027 Run the identity contract suite against the OIDC adapter talking to the fake issuer in `packages/identity-oidc/test/contract.test.ts`

### Server shell

- [x] T028 Implement config loading with zod: every `IP_*` variable, `*_FILE` secret variants, start-up failure naming the missing variable (never its value) in `apps/server/src/config.ts` with tests in `apps/server/test/config.test.ts`
- [x] T029 Implement operator sessions (random id, hashed in the store, `HttpOnly; Secure; SameSite=Lax`, 12 h lifetime, 1 h idle) and the CSRF token plus `Origin` check for state-changing `/api` calls in `apps/server/src/auth/session.ts`
- [x] T030 Implement `/auth/sign-in`, `/auth/callback`, `/auth/sign-out`; refuse and audit non-operators in `apps/server/src/auth/routes.ts`
- [x] T031 Implement agent keys: create (shown once, stores SHA-256 and 8-char prefix), list, revoke, and bearer verification in `packages/core/src/app/agent-keys.ts` and `apps/server/src/api/agent-keys.ts`
- [x] T032 Build the Hono app composition root: wire adapters to ports from config, mount `/auth`, `/api` (session only, rejects bearer keys), `/mcp` (bearer only, rejects session cookies), `/healthz`, and run start-up checks plus migrations before listening in `apps/server/src/app.ts` and `apps/server/src/index.ts`
- [x] T033 Mount the MCP server (`@modelcontextprotocol/server`, `WebStandardStreamableHTTPServerTransport`) at `/mcp` with bearer auth putting the key id into `authInfo`, and an audit wrapper so every tool call is recorded allowed or refused, in `apps/server/src/mcp/server.ts`
- [x] T034 Return a clear "record store unavailable" error from `/api`, `/mcp` and the UI when the store is unreachable, and report it in `/healthz`, in `apps/server/src/middleware/store-guard.ts`
- [x] T035 Test surface separation: a session cookie on `/mcp` and a bearer key on `/api` are refused and audited; an unauthenticated call is refused and audited as `anonymous`, in `apps/server/test/surfaces.test.ts`

### UI shell

- [x] T036 Scaffold React Router 8 framework mode in `apps/web` (Vite 8, Tailwind 4, shadcn `button card input label table badge`), with `react-router typegen` before type-check
- [x] T037 Implement the Hono bridge: `apps/web/server.ts` wraps `createRequestHandler`; `apps/server/src/web.ts` serves `build/client` assets, keeps `/auth`, `/api`, `/mcp`, `/healthz` reserved, and passes the load context (research R7)
- [x] T038 Implement the root loader identity gate and app shell (navigation: Inventory, Plans, Audit, Agent keys; sign-out) in `apps/web/app/root.tsx` and `apps/web/app/shell.tsx`
- [x] T039 Implement the dev server: Vite in middleware mode inside the Hono process behind a dev-only dynamic import in `apps/server/src/dev.ts`
- [x] T040 Build the agent keys page (create with one-time reveal, list, revoke) in `apps/web/app/routes/agent-keys.tsx`

**Checkpoint**: an operator signs in through the fake issuer and sees an empty shell; agent keys can be created and revoked; every call is audited; all three port suites pass on every adapter so far.

---

## Phase 3: User Story 1 - See what is running (Priority: P1) 🎯 MVP

**Goal**: a live inventory of nodes and QEMU VMs, in the UI and as agent tools.

**Independent Test**: spec US1. Compare the inventory with the fake hypervisor's state; stop a
VM out of band and see it change within 15 s; call `list_vms` with an agent key.

### Tests for User Story 1

- [x] T041 [P] [US1] Run the hypervisor contract suite against the fake hypervisor in `packages/hypervisor-fake/test/contract.test.ts`
- [x] T042 [P] [US1] Record Proxmox HTTP fixtures for `/nodes`, `/cluster/resources?type=vm` (with an lxc entry and a template to be filtered), `qemu/{vmid}/status/current` and `qemu/{vmid}/config` using placeholder names and RFC 5737 addresses in `packages/hypervisor-proxmox/test/fixtures/`
- [x] T043 [US1] Test inventory staleness: 3 failed polls or 20 s without a good read marks the cache stale and hides actions, in `packages/core/test/inventory.test.ts`

### Implementation for User Story 1

- [x] T044 [P] [US1] Implement the fake hypervisor read side (nodes, VMs, `configDigest`, out-of-band state changes, scripted latency) and the demo CLI `pnpm demo:fake stop|start <name>` in `packages/hypervisor-fake/src/`
- [x] T045 [US1] Implement the Proxmox HTTP client (`PVEAPIToken` header, TLS options incl. custom CA, typed error mapping naming missing privileges) in `packages/hypervisor-proxmox/src/client.ts`
- [x] T046 [US1] Implement Proxmox `capabilities`, `listNodes`, `listVms` (qemu only, no templates, `disk.used = null`), `getVm` (with config `digest` as `configDigest`) in `packages/hypervisor-proxmox/src/index.ts`; run the read cases of the contract suite against fixtures in `packages/hypervisor-proxmox/test/contract.test.ts`
- [x] T047 [US1] Implement the inventory service: shared poll (5 s with subscribers, 60 s idle), cache with `confirmedAt`, diff events, staleness rule, in `packages/core/src/app/inventory.ts`
- [x] T048 [US1] Add `GET /api/inventory` and the SSE stream `GET /api/inventory/events` in `apps/server/src/api/inventory.ts`
- [x] T049 [US1] Add MCP tools `list_nodes`, `list_vms`, `get_vm` (read-only annotations) in `apps/server/src/mcp/tools/inventory.ts`
- [x] T050 [US1] Build the inventory page: nodes with VMs, state badges, CPU, memory, disk size, uptime, live updates through a `clientLoader` SSE subscription, stale banner with last-confirmed time, in `apps/web/app/routes/inventory.tsx`
- [x] T051 [US1] Add the opt-in live test `test:live` that runs the full hypervisor contract suite against a real host from `IP_TEST_PVE_*` variables, skipped when unset, in `packages/hypervisor-proxmox/test/live.test.ts`

**Checkpoint**: US1 works alone: inventory in the UI and over MCP, stale handling, audited reads.

---

## Phase 4: User Story 2 - Power a VM with approval (Priority: P1)

**Goal**: the write gate (plan, approve, claim, apply, audit) proven on start, shutdown and reboot.

**Independent Test**: spec US2 and quickstart steps 5–7.

### Tests for User Story 2 (required by Principle III)

- [x] T052 [P] [US2] Unit-test the plan state machine: every legal and illegal transition, expiry on read, final states, in `packages/core/test/plan-state.test.ts`
- [x] T053 [P] [US2] Unit-test the fingerprint: status, node, name, lock, `configDigest`, target counter; a missing VM is drift, in `packages/core/test/fingerprint.test.ts`
- [x] T054 [US2] Write the gate refusal matrix (SC-004): apply refused for pending, rejected, expired, invalid, applying, applied; approve refused for agents and for a stale `planVersion`; refusal codes in `packages/core/test/gate-refusals.test.ts`; each refusal audited on both surfaces in `apps/server/test/plans.test.ts` (amended: the gate audits the apply lifecycle, surfaces audit their calls)
- [x] T055 [US2] Test concurrency on PostgreSQL: the same plan applied twice at once runs once; two approved plans on one VM applied at once, exactly one runs and the other ends `invalid`, in `packages/store-postgres/test/gate-concurrency.test.ts`
- [x] T056 [US2] Test the restart rule: a plan left `applying` becomes `applied` with outcome `unknown`, audited, never retried, in `packages/core/test/restart.test.ts`
- [x] T057 [US2] Test audit ordering: when the intent append fails, no hypervisor call is made and the outcome is `failed`, in `packages/core/test/apply-ordering.test.ts`

### Implementation for User Story 2

- [x] T058 [P] [US2] Implement the plan state machine and step model in `packages/core/src/domain/plan.ts`
- [x] T059 [P] [US2] Implement fingerprint capture and comparison in `packages/core/src/domain/fingerprint.ts`
- [x] T060 [US2] Implement `plan_change` for `vm.start`, `vm.shutdown`, `vm.reboot`: validate input, call `precheck`, capture the fingerprint and target counter, set `expiresAt` from `IP_PLAN_TTL_MINUTES` (1–120, default 15), in `packages/core/src/app/gate.ts` (`planChange`; amended: one gate module)
- [x] T061 [US2] Implement approve and reject (operator only, `planVersion` check, approval record) in `packages/core/src/app/gate.ts` (`approve`, `reject`)
- [x] T062 [US2] Implement `apply_change`: drift check, claim transaction (plan CAS plus target-counter CAS), intent audit, server-side step runner independent of the request, task polling, outcome record, `waitSec` handling, in `packages/core/src/app/gate.ts` (`applyChange`, step runner)
- [x] T063 [US2] Implement the start-up recovery for `applying` plans in `packages/core/src/app/gate.ts` (`recover`), called from `apps/server/src/index.ts` and `dev.ts`
- [x] T064 [P] [US2] Implement fake hypervisor power actions and tasks (a VM that ignores shutdown, task logs line by line) in `packages/hypervisor-fake/src/actions.ts`
- [x] T065 [US2] Implement Proxmox `precheck` (lock busy), `start`, `shutdown` (always `forceStop=0`), `reboot`, `taskStatus` (`OK` and `WARNINGS: N` are success) and `taskLog` (tail by last `n`, drop the empty-log line) in `packages/hypervisor-proxmox/src/actions.ts` and `packages/hypervisor-proxmox/src/tasks.ts`, with fixtures for each endpoint
- [x] T066 [US2] Add `POST /api/plans`, `GET /api/plans/:id`, `POST /api/plans/:id/approve`, `POST /api/plans/:id/reject`, `POST /api/plans/:id/apply`, and the task log SSE `GET /api/plans/:id/log` in `apps/server/src/api/plans.ts`
- [x] T067 [US2] Add MCP tools `plan_change`, `get_plan`, `apply_change`, `get_task_log`, `list_plans`; confirm no approve or reject tool is registered, in `apps/server/src/mcp/tools/plans.ts` with tests in `apps/server/test/plans.test.ts`
- [x] T068 [US2] Build the plan UI: power action buttons on each VM (hidden when stale or unsupported), plan review page (action, target, observed state, steps, expiry countdown, approve and reject), live task log during apply, in `apps/web/app/routes/plans.$id.tsx` and `apps/web/app/components/vm-actions.tsx`

**Checkpoint**: US2 works alone on top of US1: an agent plans a reboot, the operator approves, apply streams the log, and every refusal case is refused and audited.

---

## Phase 5: User Story 3 - Take and list snapshots (Priority: P2)

**Goal**: snapshot create through the gate, and snapshot listing.

**Independent Test**: spec US3.

### Tests for User Story 3

- [x] T069 [P] [US3] Add Proxmox fixtures for snapshot list (with the `current` pseudo-entry), create, and the `feature?feature=snapshot` precheck, in `packages/hypervisor-proxmox/test/fixtures/snapshots/`
- [x] T070 [US3] Gate test: `snapshot.create` follows plan, approve, apply; a duplicate name and an invalid name fail at plan time; a memory snapshot is refused when the VM config holds `amd-sev`, `intel-tdx` or `virtiofs`, in `packages/core/test/gate-apply.test.ts` and `gate-refusals.test.ts`; memory blockers in the hypervisor contract suite (amended paths)

### Implementation for User Story 3

- [x] T071 [P] [US3] Implement fake hypervisor snapshots (create, list, a VM on storage without snapshot support) in `packages/hypervisor-fake/src/snapshots.ts`
- [x] T072 [US3] Implement Proxmox `listSnapshots`, `createSnapshot`, and the snapshot parts of `precheck` (name rule `[a-z][a-z0-9_-]+` up to 40 chars, storage feature check, memory-state blockers) in `packages/hypervisor-proxmox/src/snapshots.ts`
- [x] T073 [US3] Extend `plan_change` with `snapshot.create` (name, description up to 1,000 chars as data, `includeMemory`) in `packages/core/src/app/gate.ts`
- [x] T074 [US3] Add `GET /api/vms/:vmid/snapshots` and the MCP tool `list_snapshots` in `apps/server/src/api/snapshots.ts` and `apps/server/src/mcp/tools/snapshots.ts`
- [x] T075 [US3] Build the snapshot list and "take snapshot" form on the VM detail page in `apps/web/app/routes/vms.$vmid.tsx`

**Checkpoint**: US3 works alone on top of US2.

---

## Phase 6: User Story 4 - Roll back safely (Priority: P2)

**Goal**: rollback as a destructive two-step plan with a safety snapshot first.

**Independent Test**: spec US4 and quickstart step 8.

### Tests for User Story 4

- [x] T076 [US4] Gate test: a rollback plan has two steps in order and `destructive = true`; when the safety snapshot fails, step 2 is skipped and the outcome is `failed`; a missing target snapshot at apply time is drift; after success a `ip-safety-<8 hex>` snapshot exists (SC-006), in `packages/core/test/gate-apply.test.ts` and `gate-refusals.test.ts` (amended paths); verified live on the demo stack
- [x] T077 [P] [US4] Add Proxmox fixtures for rollback (`start=0`) in `packages/hypervisor-proxmox/test/fixtures/rollback/`

### Implementation for User Story 4

- [x] T078 [US4] Implement fake hypervisor rollback (memory snapshot resumes running; otherwise stopped) in `packages/hypervisor-fake/src/snapshots.ts`
- [x] T079 [US4] Implement Proxmox `rollback` (always `start=0`) in `packages/hypervisor-proxmox/src/snapshots.ts`
- [x] T080 [US4] Extend `plan_change` with `snapshot.rollback`: safety snapshot step (no memory, random name, description naming plan and target), `snapshotPresent` in the fingerprint, expected result noting a memory snapshot resumes running, in `packages/core/src/app/gate.ts`
- [x] T081 [US4] Build the destructive approval view: raw action and target, both steps, "current state will be lost except the safety snapshot" warning, in `apps/web/app/routes/plans.$id.tsx`

**Checkpoint**: US4 works on top of US3.

---

## Phase 7: User Story 5 - Review what happened (Priority: P3)

**Goal**: filterable audit log, plan history and integrity check, in the UI and over MCP.

**Independent Test**: spec US5 and quickstart steps 9–10.

### Tests for User Story 5

- [x] T082 [US5] Test audit query filters (time range, actor, VM, outcome) and pagination, and that a directly altered row is reported by `verify_audit` (SC-005), in `packages/store-postgres/test/audit-query.test.ts`

### Implementation for User Story 5

- [x] T083 [US5] Add `GET /api/audit`, `POST /api/audit/verify`, and MCP tools `query_audit` and `verify_audit` in `apps/server/src/api/audit.ts` and `apps/server/src/mcp/tools/audit.ts`
- [x] T084 [US5] Build the audit page (filters, newest first, link to plan) and the plans list page (status and VM filters) in `apps/web/app/routes/audit.tsx` and `apps/web/app/routes/plans.tsx`
- [x] T085 [US5] Add the demo tamper script `pnpm demo:tamper` that edits one audit row through a superuser connection in `scripts/demo-tamper.mjs`

**Checkpoint**: all five stories work; the quickstart walk passes by hand.

---

## Phase 8: Polish & Cross-Cutting Concerns

- [x] T086 Write the multi-stage `Dockerfile` (Node 26, non-root user, production deps only, `HEALTHCHECK` on `/healthz`) and a release workflow publishing amd64 and arm64 images to GHCR in `.github/workflows/release.yml`
- [x] T087 [P] Write `deploy/compose.yaml` (app + PostgreSQL 18, secrets as files) and `deploy/compose.demo.yaml` (+ fake issuer + fake hypervisor with VMs `demo-web` 9001, `demo-db` 9002, `demo-ci` 9003, `demo-off` 9004)
- [x] T088 [P] Add the demo MCP client `pnpm demo:mcp --key <key> <tool> <json>` in `scripts/demo-mcp.mjs`
- [x] T089 Write the Playwright end-to-end walk of quickstart section 3 against `compose.demo.yaml` in `e2e/quickstart.spec.ts`, and run it in CI
- [x] T090 [P] Write `docs/deploy.md`: environment variables, OIDC provider setup with an operator group, the Proxmox custom role (`VM.Audit VM.PowerMgmt VM.Snapshot VM.Snapshot.Rollback Sys.Audit`) and token, connecting an MCP client with a bearer key, upgrade and restore notes
- [x] T091 [P] Update `README.md` with what slice 1 does, the quickstart pointer and the ADR list
- [x] T092 Run the performance check for SC-001 (100 VMs across 5 fake nodes, inventory under 3 s) in `apps/server/test/perf-inventory.test.ts`
- [x] T093 Run `pnpm check`, the e2e walk, `bash scripts/check-denylist.sh` and the boundary check; record results in the PR

---

## Dependencies & Execution Order

### Phase dependencies

- **Setup (Phase 1)**: no dependencies.
- **Foundational (Phase 2)**: depends on Setup. Blocks every user story.
- **US1 (Phase 3)**: depends on Foundational.
- **US2 (Phase 4)**: depends on US1 (actions need the inventory and `getVm`).
- **US3 (Phase 5)**: depends on US2 (the gate).
- **US4 (Phase 6)**: depends on US3 (snapshots).
- **US5 (Phase 7)**: depends on Foundational (audit) and is most useful after US2; it can run in parallel with US3 and US4.
- **Polish (Phase 8)**: depends on all stories; T086–T088 can start after US1.

### Within each story

- Tests first; they must fail before implementation.
- Domain before application services; services before API and MCP; API before UI.

### Parallel opportunities

- Phase 1: T003, T004, T005, T008 together after T001–T002.
- Phase 2: the three port definitions (T009–T011) and three contract suites (T012–T014) together; the memory store (T015), fake issuer (T025) and domain primitives (T020, T021) alongside the PostgreSQL work.
- US1: fake hypervisor (T044) alongside Proxmox fixtures and client (T042, T045).
- US2: state machine (T058) and fingerprint (T059) together; fake actions (T064) alongside Proxmox actions (T065).
- US5 alongside US3 and US4.

## Parallel Example: User Story 2

```text
Task: "T052 Unit-test the plan state machine in packages/core/test/plan-state.test.ts"
Task: "T053 Unit-test the fingerprint in packages/core/test/fingerprint.test.ts"
Then:
Task: "T058 Implement the plan state machine in packages/core/src/domain/plan.ts"
Task: "T059 Implement fingerprint capture and comparison in packages/core/src/domain/fingerprint.ts"
Task: "T064 Implement fake hypervisor power actions in packages/hypervisor-fake/src/actions.ts"
```

## Implementation Strategy

This slice merges as one PR (constitution Principle V). The phases are internal checkpoints,
not separate PRs.

1. Phases 1–2: foundations, proven by the three contract suites and the sign-in round trip.
2. Phase 3 (US1): the first demonstrable state, a live inventory. It is not mergeable alone,
   because a read-only stub must not stand in for the write path.
3. Phase 4 (US2): the write gate. This is the slice's core risk, so it comes right after US1.
4. Phases 5–7: snapshots, rollback, review.
5. Phase 8: image, deployment docs, end-to-end walk; then the PR.
