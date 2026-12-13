# Plan: knowledge search tool

**Task:** TASK-149 · **Spec:** [spec.md](spec.md)

## Files

- `packages/core/src/app/operations/knowledge-search.ts` (new; register in index/registry), with
  `docs.ts` (spec 096) as the pattern for `evidence.document`.
- `packages/core/src/app/qa-query.ts`: expose the retrieval the tool needs without changing the
  answer path's behaviour. `OperationServices` gains what the tool needs to reach the same sources
  (a `knowledge` service built where the Qa sources are built in apps/server).
- `assist/profiles.ts` base set, `CHAT_BASE_TOOL_SET`, `DEFAULT_AGENT_TOOL_SET`, web mirror
  `apps/web/app/lib/assist.ts` `BASE_TOOL_IDS`. Keep every profile at 15 tools or fewer.
- `qa-prompts.ts` rule 13.
- `packages/llm-fake/src/demo.ts` tool step; `evals/golden/demo.json` case.
- `docs/qa-retrieval.md` (one section); `docs/deploy.md` only if a setting is added (none expected).
- Cedar: read operations need no mapping (as in spec 096); check this.

## Tests (first)

As in spec D3. Run the affected packages while working. Finish with
`npm_config_manage_package_manager_versions=false TURBO_TELEMETRY_DISABLED=1 pnpm check --continue`,
including the clock-shift job's concern: tests use the injected clock.
