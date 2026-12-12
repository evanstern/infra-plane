# Implementation Plan: Agent-authored pull requests for fixes

**Spec:** 117 · **Card:** TASK-57 · **ADR:** 0073

| Layer | Where | Change |
| ----- | ----- | ------ |
| Contracts | `packages/contracts` | agent key `prRepos`; `fix-pr.opened` timeline kind; run pull-request list schema; `rate-limited` error code |
| Domain | `packages/core/src/domain/secret-scan.ts` | secret-shape set and `findSecret` (D5); `redact.ts` is log-only and too narrow, so this is a new exported set that includes its shapes |
| Operation | `packages/core/src/app/operations/fix-pr.ts` | `forge_open_fix_pr` (D1-D9): guards, forbidden-path constant, cap from the audit log, preview via `fileDiffPayload`; `AgentPrConfig` on `OperationServices` |
| Agent keys | `packages/core/src/app/agent-keys.ts`, `apps/api/src/api/agent-keys.ts` | optional `prRepos`; refused on save outside the deployment list |
| Run page and Timeline | `run-pull-requests.ts`, `timeline-audit.ts`, `apps/api/src/api/agents.ts` | `GET /api/agents/runs/:id/pull-requests`; audit mapping to `fix-pr.opened` |
| Tool sets | `tool-sets.ts` | default set gains the tool; counts and MCP goldens move by one |
| Server | `config.ts`, `capture-wiring.ts`, `app.ts` | `IP_AGENT_PR_REPOS`, `IP_AGENT_PR_DAILY_MAX`; demo shares the fake forge and `example/infra` |
| Web | agent keys page, run page, `timeline-row.tsx` | field and column; Pull requests card; label and icon |
| Docs | `docs/agent-fix-pull-requests.md`, `docs/deploy.md`, `docs/mcp-gateway.md`, ADR-0073 | |
| e2e | `e2e/fix-pull-requests.spec.ts` | key, MCP call, run page, Timeline |

## Decisions taken while building

- The preview merges the per-file diffs into one `diff` payload (the confirmation carries one).
- A path is forbidden at any depth (`sub/.github/...`), a superset of D4.
- The operator has no chat profile for this tool yet; the operation supports an operator actor with
  preview, and wiring it into a profile is a separate card.
