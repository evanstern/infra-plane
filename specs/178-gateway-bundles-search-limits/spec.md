# Feature Specification: Gateway tool bundles, tool search, hooks and rate limits

**Spec:** 178 · **Card:** TASK-204 · **Created:** 2026-12-17 · **Status:** Ready

**Input:** ADR-0127 (gateway layer; import rule: `packages/gateway` imports only contracts, zod and
node built-ins; every integration a port with a fake), ADR-0070 (MCP auth gateway), ADR-0133
(Cedar decides each tool call; `tools/list` filtered per caller), spec 171 (gateway package), spec
175 (both MCP eras, tool-list `ttlMs` / private `cacheScope`), spec 173 (gateway guard port).
Integration rules: several adapters per port chosen in config, none on by assumption; a docs page
per adapter with config keys, a copy-paste example and how to verify; zod-checked config with errors
naming the doc page.

## Outcome

Callers of the gateway can be given a small, named set of tools instead of every upstream's full
list, can find the right tool by asking, and can't flood an upstream. Operators can add request and
response hooks without changing the relay.

## Decisions

- **D1. Bundles.** A bundle is a named set of gateway tools served as its own MCP endpoint (a
  "virtual MCP server"): `/mcp/gateway/bundle/<name>`. Defined in the upstreams baseline file under
  a new top-level `bundles:` list and as app records (`mcp-bundle`, same layering as upstreams:
  file entry overridable per field or disabled, never deleted; tombstone on reset), editable by the
  operator in Settings beside the MCP upstreams. Fields: `name` (same pattern as upstream names),
  `description`, `tools` (a list of `ext.<upstream>.<tool>` ids, each may end in `*` as a prefix
  glob), `enabled`. Tool names inside a bundle are the qualified `<upstream>__<tool>` form so two
  upstreams can't collide; the relay maps back. `tools/list` on a bundle returns only matching tools,
  still filtered by Cedar for the caller (ADR-0133). `tools/call` of a tool outside the bundle is
  refused with a new error code `gateway.not_in_bundle` (JSON-RPC invalid params). Both MCP eras
  work on a bundle endpoint exactly as on an upstream endpoint (spec 175). A bundle naming an
  unknown upstream is a config problem at start-up for file entries and a 422 for app records.
- **D2. Tool search.** Every gateway endpoint (upstream and bundle) offers one extra tool,
  `gateway__search_tools` `{ query: string, limit?: 1..10 (default 10) }`, returning the best
  matching tools the caller may call (Cedar-filtered first, then ranked) as `{ name, description,
  score }[]`, plus each tool's input schema. Optional per endpoint: `IP_GATEWAY_TOOL_SEARCH=on|off`
  (default `off`, nothing by assumption). When a bundle sets `searchOnly: true`, its `tools/list`
  returns only `gateway__search_tools` and tools are called by their qualified name (the pattern for
  very large tool sets). Ranking goes through a `ToolSearchPort` declared in `packages/gateway`
  (`index(tools)`, `search(query, limit)`):
  - `lexical` adapter (default when search is on): BM25 over name, description and parameter names,
    pure TypeScript inside the gateway package, no dependency.
  - `embeddings` adapter: cosine similarity over vectors from an OpenAI-compatible `/v1/embeddings`
    endpoint (a local model server such as Ollama or a router). Declared structurally as
    `GatewayEmbedPort` in the gateway; the HTTP client lives in a new adapter package
    `packages/embed-openai` wired by the app. Config `IP_GATEWAY_EMBED_URL`,
    `IP_GATEWAY_EMBED_MODEL`, `IP_GATEWAY_EMBED_KEY_ENV` (key only by env-var name). Vectors are
    cached per tool by a hash of name+description+schema; a failed embed call falls back to lexical
    for that query and is audited `search.fallback`.
  - `fake` adapter for tests and the demo (deterministic order).
  Selected by `IP_GATEWAY_TOOL_SEARCH_ADAPTER=lexical|embeddings|fake`.
- **D3. Hooks.** A `GatewayHookPort` in the gateway with two stages, `request` (before policy and
  the upstream call) and `response` (after the upstream answers, before the guard screens the
  result). A hook returns `{ action: "continue" }`, `{ action: "replace", message }` (a changed
  JSON-RPC message of the same method) or `{ action: "refuse", code, message }` (answered with
  `gateway.hook_refused`). Hooks run in configured order; the first refuse stops the chain. Hooks
  can only narrow: a `request` replace is re-checked by Cedar (the decision is on the replaced
  message), and a `response` replace still passes the guard, so a hook never widens what policy
  or the guard allow (ADR-0127 decision 6). Adapters: `fake`, `header-inject` (adds configured
  headers by env-var name to the upstream call; values never logged), `deny-args` (refuses calls
  whose arguments match configured JSON-pointer + regex rules), `http` (POSTs the message to an
  operator's webhook with a timeout; a timeout or non-2xx counts as `continue` or `refuse` per
  `failMode`, default `refuse`). Config: `hooks:` list in the upstreams baseline file
  (`{ id, adapter, stage, upstreams?: [], bundles?: [], ...adapter fields }`), zod-checked. Each
  replace or refuse is audited with the hook id; message bodies are not stored.
- **D4. Rate limits.** Token buckets keyed per caller (actor key: agent key id, OAuth subject, or
  operator) and per upstream, in the gateway, kept in memory per process (stated limit: limits are
  per gateway process; a later card may add a shared store). Config per upstream and per bundle in
  the baseline file / records: `limits: { perCaller?: { rate, burst }, perUpstream?: { rate,
  burst } }` (`rate` is calls per minute), and global defaults `IP_GATEWAY_RATE_PER_CALLER`,
  `IP_GATEWAY_RATE_PER_UPSTREAM` (unset = no limit). Only `tools/call` and `resources/read` count;
  `initialize`, `ping` and lists don't. Over the limit: JSON-RPC error `gateway.rate_limited` with
  HTTP 429 and `Retry-After`, audited as outcome `refused` with reason `rate_limited` and which
  bucket. Settings shows each upstream's limits and current fill as read-only status.
- **D5. Audit.** New audit arguments: `bundle` (when the call came through a bundle), `hook` ids
  that acted, `limit` bucket on a refusal, `search` (`query` length and adapter only, never the query
  text, since it may hold untrusted text). New error codes in contracts with their HTTP statuses:
  `gateway.not_in_bundle` (400), `gateway.hook_refused` (403), `gateway.rate_limited` (429). The
  status table gains the outcome reason `rate_limited` (update the gallery badge count in
  `e2e/gallery.spec.ts` if a state entry is added).
- **D6. Import rule.** All of D1 to D4's logic lives in `packages/gateway` against its own ports;
  `packages/embed-openai` and the hook HTTP adapter are adapter packages; the app wires them. The
  boundaries check stays green and is not loosened.
- **D7. Docs.** `docs/mcp-gateway.md` gains Bundles, Tool search, Hooks and Rate limits sections; a
  docs page per adapter (`docs/gateway/tool-search-lexical.md`, `-embeddings.md`, `-fake.md`,
  `docs/gateway/hook-header-inject.md`, `hook-deny-args.md`, `hook-http.md`, `hook-fake.md`) with
  config keys, a copy-paste example and how to verify; the gateway layer page
  (`docs/architecture/layers/`) updated; help note `docs/help/tool-bundles.md` for the operator
  (what a bundle is, how to give an agent one, how limits show). Examples use placeholders only
  (`demo`, `example.internal`).

## Success criteria

- **SC1.** A bundle endpoint lists only its tools (Cedar-filtered) and refuses a call outside it;
  both MCP eras pass on the bundle endpoint. (AC #1)
- **SC2.** With search on, `gateway__search_tools` returns at most 10 tools ranked by the chosen
  adapter, only tools the caller may call; the lexical adapter ranks a fixture query's expected tool
  first; the embeddings adapter falls back to lexical when the endpoint fails. (AC #2)
- **SC3.** A request hook can replace (re-checked by Cedar) or refuse; a response hook can replace
  (still screened by the guard) or refuse; each is audited. (AC #3)
- **SC4.** Per-caller and per-upstream limits are configurable, refuse with 429 and `Retry-After`
  when exceeded, and are audited with the bucket. (AC #4)
- **SC5.** Gateway contract tests run for every new port's fake and real adapters; the boundaries
  check passes; config errors name the doc page.

## Out of scope

Shared (multi-process) rate-limit store; per-tool limits; bundle-level OAuth scopes (TASK-205);
LAN discovery of unregistered MCP servers.
