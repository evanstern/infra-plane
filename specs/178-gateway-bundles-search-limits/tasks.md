# Tasks: Gateway bundles, tool search, hooks and rate limits (spec 178)

## Phase 1: Contracts and bundles

- [ ] T001 Contracts: bundle file entry and record schemas, `hooks:` and `limits:` schemas, error codes `gateway.not_in_bundle` (400), `gateway.hook_refused` (403), `gateway.rate_limited` (429), audit argument shapes (D1, D3, D4, D5)
- [ ] T002 Bundle registry in `packages/gateway` (file layered with `mcp-bundle` records, tombstones, compare-and-set), qualified `<upstream>__<tool>` names, glob matching; bundle endpoint `/mcp/gateway/bundle/<name>` in both eras; Cedar-filtered lists; refusal outside the bundle; API + Settings editing beside MCP upstreams (D1, SC1)

## Phase 2: Tool search

- [ ] T003 `ToolSearchPort` + contract tests; `lexical` (BM25) and `fake` adapters; `gateway__search_tools` on every endpoint when on; `searchOnly` bundles (D2)
- [ ] T004 `GatewayEmbedPort` + `packages/embed-openai` adapter (OpenAI-compatible `/v1/embeddings`, key by env-var name, vector cache by hash, lexical fallback audited `search.fallback`); config keys zod-checked with doc-page errors (D2, SC2)

## Phase 3: Hooks and limits

- [ ] T005 `GatewayHookPort` + contract tests; `fake`, `header-inject`, `deny-args`, `http` adapters; ordering, first refuse stops, request replace re-checked by Cedar, response replace still guarded; audit with hook id (D3, SC3)
- [ ] T006 Token-bucket limits per caller and per upstream/bundle (in-memory per process), env defaults, 429 + `Retry-After`, audit reason `rate_limited` with bucket; Settings read-only status (D4, SC4)

## Phase 4: Docs and checks

- [ ] T007 Docs: `docs/mcp-gateway.md` sections, adapter pages under `docs/gateway/`, layer page, help note `docs/help/tool-bundles.md` (+ INDEX wikilink only), placeholders only (D7)
- [ ] T008 Boundaries check green, gallery count updated if a state entry was added, full gate (D6, SC5)
