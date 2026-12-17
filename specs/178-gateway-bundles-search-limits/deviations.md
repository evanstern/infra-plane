# Deviations from the spec (TASK-204)

1. **Hooks run on `tools/call` only.** The spec says "a message"; request and response hooks
   (including `deny-args`, which reads `arguments`) run on calls. Lists, `ping`, `initialize`,
   `resources/read` and `prompts/get` pass through unhooked.
2. **`continue` may carry headers.** `HookResult` has `{ action: "continue", headers? }` so the
   `header-inject` adapter can hand headers to the upstream call. Only the relay reads them; they are
   never audited. A hook's `refuse` `code` is kept in the result type but the caller always sees
   `gateway.hook_refused`.
3. **Extra error codes.** Beside the three codes of D5, the bundle registry adds
   `mcp_bundle.conflict` (409), `mcp_bundle.not_found` (404) and `mcp_bundle.invalid` (422, an
   unknown server in a tool id), mirroring `mcp_upstream.*`.
4. **Limit scopes, stated.** `perCaller` is one bucket per caller *and* upstream (so a limit on one
   server does not spend a caller's budget on another); `perUpstream` is one bucket per upstream. On a
   bundle, `perCaller` and `perUpstream` apply to the bundle endpoint only (buckets `bundle-caller`
   and `bundle`), on top of the upstream's own limits for the inner call. The env defaults use
   `burst = rate` and apply to upstreams, not bundles. The limiter also applies to in-process calls
   (the assistant's pass-through calls).
5. **Bundle upstream sessions.** A bundle endpoint has no session with an upstream. For a 2025-era
   call the gateway opens one itself (`initialize` + `notifications/initialized`) per call and per
   list refresh; sessions are not cached. A 2026-era call through a bundle needs a 2026-era upstream,
   as on an upstream endpoint. An unreachable upstream contributes no tools to a bundle's list.
6. **Bundle methods.** A bundle serves `initialize`, `notifications/initialized`, `ping`,
   `tools/list`, `tools/call` and (2026) `server/discover`; resources and prompts are refused with
   `gateway.method_not_allowed`.
7. **Start-up check for file bundles.** A file bundle's tool ids must name servers defined in the
   same file (the demo has no bundle); a server that exists only as an app record is not seen at
   start-up. App records are checked against the live registry (422).
8. **Audit keys are flat.** The target holds `bundle`, `bundleTool` (the qualified name), `hooks`
   (ids, comma separated), `toolAfterHooks` (when a hook renamed the tool), `limitBucket`,
   `searchAdapter` and `searchQueryLength`. The `rate_limited` reason is the bare word, as the spec
   says, not `gateway.rate_limited`. The search fallback is its own entry, `gateway.search.fallback`.
9. **No new status-table state.** `refused` already exists as an audit outcome and `rate_limited` is
   its reason text, so the gallery badge count in `e2e/gallery.spec.ts` is unchanged.
10. **No assistant operations for bundles.** Bundles are edited through `/api/mcp-bundles` and
    Settings only; the `gateway_upstream_*` assistant operations are not mirrored.
11. **Search specifics.** The search tool is not itself a Cedar decision: it only lists tools Cedar
    already allowed. With search off, `searchOnly` has no effect (the bundle lists its tools). The
    search tool's results sit in `structuredContent.results` and as JSON text. Setting an adapter
    key while `IP_GATEWAY_TOOL_SEARCH` is not `on` is a start-up problem rather than ignored.
12. **New packages.** `packages/embed-openai` and `packages/hook-http`. `hook-http` types its entry
    structurally and does not import the contracts. `pnpm-lock.yaml` gains the two workspace links.
13. **Settings.** Limits are read-only text with the fill (the file or `/api/mcp-upstreams` sets
    them); the bundle form takes tools one per row in a textarea.
