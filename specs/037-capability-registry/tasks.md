# Tasks: Capability registry

**Spec**: [spec.md](spec.md) · **Plan**: [plan.md](plan.md)

## Phase 1: Pin today's behaviour (US1)

- [ ] T001 [US1] Golden test: `tools/list` over the MCP endpoint (server test harness with fakes)
      serialised to `apps/server/test/fixtures/mcp-tools-list.golden.json`; test fails on any diff
- [ ] T002 [US1] Per-tool call test: for each of the 19 tools, a valid call's structured content
      shape and its audit entries (`allowed` then outcome, with tool, target, planId) asserted;
      reuse existing tests where they already cover a tool
- [ ] T003 [US1] Error-path tests kept or added: unauthenticated, `ToolRefusal`, `PortError`
      mapping, unexpected throw (extend `error-envelope.test.ts` if needed)

## Phase 2: Registry in the core (US2)

- [ ] T004 [US2] `packages/core/src/app/operations/` types, registry, `invokeOperation`, unit
      tests (audit order, refusal, failure, created plan link, resultTarget)
- [ ] T005 [US2] Move inventory, snapshots, plans, backups, audit, qa tools and `whoami` into
      operation files; shared input schemas to `packages/contracts`
- [ ] T006 [US2] apps/mcp registers by walking the registry; delete per-tool registration code;
      golden and per-tool tests unchanged and green
- [ ] T007 [US2] Boundary check still green; core exports documented in `packages/core/src/index.ts`

## Phase 3: Tool sets (US3)

- [ ] T008 [US3] `ToolSet`, default agent set, `resolveToolSet` with `requires` filtering; unit
      tests; set `requires` on operations that need a port feature (backups list, task log)
- [ ] T009 [US3] Agent key carries an optional tool-set id (record, view, verify); unknown id
      yields an empty set and a warning; tests
- [ ] T010 [US3] Server test: an adapter with a feature off removes the operation from
      `tools/list` and a call to it is unknown

## Phase 4: Polish

- [ ] T011 Biome format, `pnpm check`, deny-list; update apps/mcp header comments
