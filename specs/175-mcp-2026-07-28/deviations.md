# Deviations: spec 175

Where the published revision (https://modelcontextprotocol.io/specification/2026-07-28/) or the code
made a decision impossible as written, the closest faithful option was taken. Verified against the
changelog, `basic/transports/streamable-http`, `basic/versioning`, `basic/patterns/mrtr`,
`server/discover`, `server/utilities/caching` and the `ext-tasks` 2026-07-28 schema.

1. **No SDK upgrade (D2).** `@modelcontextprotocol/server` 2.5.0 is the newest release of major 2
   (`npm view` lists 2.5.0 as `latest`) and already serves 2026-07-28: `createMcpHandler`,
   `isLegacyRequest`, per-request `server/discover`, `resultType`, `serverInfo` in result `_meta`,
   `cacheHints`. Nothing was bumped and no second SDK major was introduced. All eight packages stay
   on 2.5.0.
2. **`/mcp` routes by the SDK's own classifier (D1, D2).** A request with no per-request `_meta`
   envelope takes the existing stateless transport path untouched (so the 2025 golden files cannot
   move); one that names an envelope goes to `createMcpHandler(..., { legacy: "reject" })`. The SDK
   classifies an envelope-less `server/discover` as 2025, so `apps/mcp` gives that probe the envelope
   it implies (`2026-07-28`, empty client capabilities) before handing it over: D1 says the method
   alone makes a request 2026-era.
3. **`server/discover` is cached for 60 s, `private` (D2).** The spec's sample uses `public`; the
   result lists the same capabilities for every caller, but it is served only to authenticated
   callers and the tool surface behind it is per key, so `private` is the safer reading of the
   caching page's "Choosing a Cache Scope".
4. **Error statuses follow the published transport page, not the gateway's usual 200 (D3).** Header
   validation failures (`-32020`) and `-32022` are HTTP `400` with the JSON-RPC error body; the
   gateway's existing refusals stay HTTP 200 for 2025-era calls. The envelope `gateway.header_mismatch`
   rides in `error.data` as D3 says.
5. **`MCP-Protocol-Version` is checked too (D3).** The revision requires the header on every POST and
   that it equals `_meta` protocolVersion; D3 names only `Mcp-Method` and `Mcp-Name`. The gateway
   checks all three with the same `-32020`. `Mcp-Name` may be base64 sentinel encoded
   (`=?base64?...?=`) and is decoded before comparing.
6. **`Mcp-Name` for `prompts/get` as well (D3).** The revision requires it for `tools/call`,
   `resources/read` and `prompts/get`; the gateway checks all three it relays.
7. **Check sends one `server/discover` first (D9).** `gateway-upstreams.test.ts` "lists each tool
   with its annotations" asserted the exact message list of a Check (`initialize`,
   `notifications/initialized`, `tools/list`). The probe is the first message of a Check now, so
   the assertion names `server/discover` before them. The assertion about everything the 2025 path
   sends is unchanged. A relayed 2025-era message is never preceded by a probe; only a 2026-era
   caller, or a Check, probes.
8. **The era of an upstream is remembered in the registry's memory, not in the stored record (D9).**
   `protocolEra` and `checkedAt` sit beside `toolCount` and `lastCheck`: per process, keyed on the
   upstream's transport and URL (a changed address drops it), and shown in the view. Writing it
   into the `mcp-upstream` record would bump the version on every probe and make the operator's
   next save fail with a conflict. The first 2026-era request after a restart probes again.
9. **The probe function is in the gateway package, the header work is in the adapters (D9).** The
   registry that caches the era lives in `packages/gateway`, which may not import an adapter, so
   `probeUpstreamEra` runs over the upstream port. `mcp-upstream-http` supplies the part only an
   HTTP adapter can: for a message carrying a 2026 `_meta` it sets `MCP-Protocol-Version`,
   `Mcp-Method` and `Mcp-Name` and sends no session id.
10. **A 2026 request to a 2025 upstream is `-32022` listing the 2025 versions (D9).** The spec does
    not say how a gateway answers when it speaks 2026 and the upstream does not. The gateway does
    not translate between eras; telling the client which versions this route serves for that
    upstream lets a dual-era client fall back to `initialize` on the same URL. A 2025 caller to a
    2026-only upstream is relayed as before and gets the upstream's own error.
11. **A modern method outside the list is HTTP 404 with `-32601` (D4).** The streamable-http page
    says an unimplemented method answers `404` with `-32601`; the 2025 path keeps HTTP 200.
    Refusal happens before the upstream is touched. `tasks/cancel` is not in D4's list and is not
    relayed. A task method on an upstream that does not advertise the extension is refused the
    same way.
12. **A new audit outcome `input_required` (D5).** `AUDIT_OUTCOMES` gained `input_required`, with a
    state entry for the Audit outcome pill. No stored row changes; the outcome is only written by
    the gateway for a multi round-trip hop. Its span status is OK.
13. **Task bindings are a new gateway record type `gateway-task` (D6).** The record stores the
    SHA-256 of the handle, never the handle, keyed on upstream, handle and caller; it expires with
    the result's `ttlMs` or after 24 h. The type is added to the store routing and the start-up
    capability check. Without a task store the gateway refuses `tasks/*` and refuses to hand on a
    task handle it cannot bind (`gateway.upstream_error`): an unbound handle would be pollable by
    anyone holding it.
14. **The guard fails closed (D5).** A `GatewayGuardPort` that throws blocks the reply as
    `guard.blocked`. `flag` passes the reply and is noted in the audit reason ("guard flagged an
    input request"). The same check also covers `inputRequests` in a `tasks/get` result, which
    would otherwise be a way around it. `GatewayGuardPort` is declared in
    `packages/gateway/src/ports/guard.ts` with the shape TASK-202 declares; `stage` and `origin`
    are plain strings here (`origin` is `upstream:<name>`). `guard.blocked` is a new registry code
    (403) added here; TASK-202 may add the same key.
15. **Trace context continues the caller's trace through the audit row, and is forwarded as it came
    (D8).** ADR-0111 spans are a projection of audit rows with ids derived from the row hash, which
    exists only after the call. So the gateway and `/mcp` record the caller's `traceparent` and
    `tracestate` on the row's target (`_meta` first, the HTTP header as the fallback; a malformed
    `traceparent` is ignored), and the projection puts the row's span in the caller's trace, as a
    child of the caller's span (`remote:<trace id>` groups the rows of one trace). The upstream
    receives the caller's context unchanged in `_meta` (only a 2026 upstream; a 2025 message is
    never edited). The gateway does not mint a new span id for the hop: it cannot know the row's
    span id before the upstream call returns.
16. **`query_audit`'s description does not name `input_required` (D5).** The tool list is pinned by
    golden files that must not change, and the description was built from `AUDIT_OUTCOMES`. It now
    lists the five outcomes it listed before; `input_required` is accepted as a filter (and offered
    in the Audit page's outcome filter) without being named in the MCP description. Naming it is a
    deliberate golden change for a later task.
