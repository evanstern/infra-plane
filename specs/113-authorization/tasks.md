# Tasks: Multi-user authorization

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-71, spec 113.
Commit each slice as `TASK-71: <summary>`.

## Phase 1: Port, adapters, enforcement

- [x] T001 Port, service, legacy and fake adapters, error codes, record types, contract suite
- [x] T002 `packages/authz-cedar`: schema, base policies, adapter, policy tests
- [x] T003 Enforce in `invokeOperation` and the gate; scope filters; agent-key tiers

## Phase 2: Surfaces and wiring

- [x] T004 API middleware, authz routes, list filtering, MCP tools/list filter
- [x] T005 Server config (`IP_AUTHZ*`), start-up checks, wiring in `createApp` and `index.ts`
- [x] T006 Web: People and access, tier field, owner-only Settings, plan page reason

## Phase 3: Demo, e2e, docs

- [x] T007 Demo bindings and compose settings
- [x] T008 `e2e/authorization.spec.ts`; existing walks choose a key tier
- [x] T009 `docs/authorization.md`, `docs/deploy.md` rows, ADR index row
- [ ] T010 `pnpm check` and e2e totals recorded here
