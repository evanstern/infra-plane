# Implementation Plan: A second context engine

**Spec:** 071 · **Card:** TASK-49

| Layer | Where | Change |
| ----- | ----- | ------ |
| Adapter | `packages/source-mcp` | ContextSourcePort over an MCP client (streamable HTTP, bearer), search/fetch parsing with zod, versions, deadlines; tests against an in-process MCP server (`@modelcontextprotocol/server`, as `packages/source-akashic` tests do) |
| Fake | `packages/source-mcp` test support or `source-fake` | an in-process fake search/fetch server with demo notes, used under `IP_FAKE_SOURCE` |
| Core | qa request, qa service, answer record | none (D4, per deployment): every configured source is searched for every question; `personal` stays a capability label; no request field, no `optedIn` record (an old record carrying it still parses) |
| Contracts | sources settings view | `personal` flag on the settings entry; no qa request or answer view change |
| Server | `config.ts` (`IP_MCP_SOURCES_FILE`), `mcp-sources-wiring.ts`, qa wiring, a `GET /api/settings/sources` route | load, validate, register |
| Web | Sources line label; Settings > Sources section | `(personal)` on the Sources line from the configured sources; read-only table |
| Evals | demo set | one case citing the personal demo source |
| Docs | `docs/mcp-sources.md`, `docs/deploy.md` | setup |
| e2e | `e2e/mcp-sources.spec.ts` | toggle on/off |
