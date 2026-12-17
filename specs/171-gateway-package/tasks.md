# Tasks: Gateway package, role setting and import rule

## Phase 1: Pin and share

- [x] T001 Test pinning the audit row hash and reply of a fixed gateway call and an `ext.call` (SC5), on the current code
- [x] T002 Contracts: ext catalog / call request / outcome schemas, `Actor` as the shared source, `gateway.unavailable` error code (D3, D8)

## Phase 2: The package

- [x] T003 Create `packages/gateway` (package.json, tsconfig, vitest), its ports (`mcp-upstream`, `gateway-caller-auth`, `GatewayAuditPort`, `GatewayStorePort`), `GatewayError`, util copies with the identical-output test (D4)
- [x] T004 Move relay, policy, client, tool-cache, ext catalog, upstreams and their tests; point `mcp-upstream-fake` and `-http` at the new port (D1); core `app/gateway/` removed (SC1)
- [x] T005 Core `ports/tool-gateway.ts` with `ToolGatewayPort` and `GatewayAdminPort`; `gate-ext.ts`, `operations/ext.ts`, `operations/gateway.ts`, `operations/types.ts` use them (D2); `GatewayError` mapped to `GateError`
- [x] T006 `createAgentKeyCallerAuth` into `apps/server/src/gateway-caller-auth.ts`; server wiring imports the gateway package (D5). All existing tests green (SC5)

## Phase 3: Roles

- [x] T007 `IP_ROLE` in config with zod check and doc-page error (D6)
- [x] T008 Internal routes and service token (D7)
- [x] T009 `packages/tool-gateway-http` adapter with timeout and error mapping, unit tests with a fake fetch (D7, D8)
- [ ] T010 Role-based mounting and wiring in `app.ts`, `index.ts`, `dev.ts`, readiness; role tests for all, app and gateway (SC2)

## Phase 4: Degraded mode, rule, docs

- [ ] T011 Chat turn without `ext.*` tools and with the notice when the catalog is unavailable; apply fails with `gateway.unavailable`, no retry (SC4)
- [ ] T012 Gateway import rule in `scripts/check-boundaries.mjs` with a fixture test (SC3, D9)
- [ ] T013 Dockerfile and build graph include the new packages; `docs/deploy.md#roles`, `docs/architecture/layers/tool-gateway.md` (D10)
