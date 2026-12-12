# Tasks: Agent-authored pull requests for fixes

Spec 117, TASK-57. Commit as `TASK-57: <summary>`. No push; no live forge.

## Phase 1: Decision

- [x] T001 spec.md, plan.md, tasks.md, ADR-0073 (Proposed) and its index row

## Phase 2: Core and contracts

- [x] T002 Contracts: key `prRepos`, `fix-pr.opened`, run pull-request list, `rate-limited`
- [x] T003 Secret scan set and tests (SC4)
- [x] T004 `forge_open_fix_pr`: guards, cap, draft, title and body, audit; tests for SC1-SC6
- [x] T005 Agent key `prRepos`; refusal on save
- [x] T006 Timeline mapping and run pull-request listing; tests (SC7)
- [x] T007 Default tool set; tool-set tests and MCP goldens

## Phase 3: Wiring, UI, docs

- [x] T008 Config and wiring: `IP_AGENT_PR_REPOS`, `IP_AGENT_PR_DAILY_MAX`; demo fake forge
- [x] T009 API: key route, run pull-requests route; server tests
- [x] T010 Web: key field and column, run page section, Timeline label; tests
- [x] T011 Docs: deploy variables, `docs/agent-fix-pull-requests.md`, key docs
- [ ] T012 e2e `e2e/fix-pull-requests.spec.ts` written; not run locally (demo image cannot be built in the authoring sandbox, run it in CI)
