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
