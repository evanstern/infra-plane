# Implementation Plan: A second context engine

**Spec:** 071 · **Card:** TASK-49

| Layer | Where | Change |
| ----- | ----- | ------ |
| Adapter | `packages/source-mcp` | ContextSourcePort over an MCP client (streamable HTTP, bearer), search/fetch parsing with zod, versions, deadlines; tests against an in-process MCP server (`@modelcontextprotocol/server`, as `packages/source-akashic` tests do) |
| Fake | `packages/source-mcp` test support or `source-fake` | an in-process fake search/fetch server with demo notes, used under `IP_FAKE_SOURCE` |
| Core | qa request, qa service, answer record | `personalSources: boolean` (or a list) on the ask request; core filters personal sources unless the caller is the operator and opted in; record `sources.optedIn`; agent runs, scheduler and evals pass false |
| Contracts | qa request and answer view; sources settings view | new fields with defaults |
| Server | `config.ts` (`IP_MCP_SOURCES_FILE`), `mcp-sources-wiring.ts`, qa wiring, a `GET /api/settings/sources` route | load, validate, register |
| Web | Ask and assistant panel composer toggle; Settings > Sources section | toggle remembered per conversation; read-only table |
| Evals | demo set | on and off cases |
| Docs | `docs/mcp-sources.md`, `docs/deploy.md` | setup |
| e2e | `e2e/mcp-sources.spec.ts` | toggle on/off |
