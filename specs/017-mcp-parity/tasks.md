# Tasks: MCP parity

**Input**: `specs/017-mcp-parity/` (spec.md, plan.md)

**Tests**: written first and run red. E2E by the orchestrator.

## Phase 1: User Story 1 - An agent and the UI see the same citations (Priority: P1)

- [ ] T001 [US1] Add a failing parity test in `apps/server/test/mcp-qa.test.ts`: MCP `ask_question` citations equal the SSE `CitationView`s for the same scripted turn, including a snippet longer than the view limit
- [ ] T002 [US1] Export `citationView` from core and use it in `ask_question` per plan.md; test passes

## Phase 2: User Story 2 - An agent can check whether its answer is still fresh (Priority: P1)

- [ ] T003 [US2] Add failing tests in `apps/server/test/mcp-qa.test.ts`: `get_answer_freshness` for the agent's own answer (fresh, then stale after a version bump), refused for another key's answer (and audited), refused for an unknown id
- [ ] T004 [US2] Register `get_answer_freshness` per plan.md; tests pass

## Phase 3: Polish & Cross-Cutting Concerns

- [ ] T005 Append the dated amendment note to `specs/007-cited-qa/contracts/qa-surfaces.md` (new tool row; MCP citations are CitationViews)
- [ ] T006 Run `pnpm check` and `bash scripts/check-denylist.sh`
- [ ] T007 E2E in light and dark against a fresh demo stack (orchestrator)

## Dependencies

- Phases 1 to 3 (T001-T006) are small and in the same files: one dispatch (recorded grouping).
