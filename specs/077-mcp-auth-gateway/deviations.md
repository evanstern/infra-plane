# Deviations and judgment calls (spec 077)

None reopens D1-D12. Each is a call the spec left open.

- One audit entry per message, carrying the final outcome, not an "allowed" entry then a "succeeded" one. This matches Story 1.1 ("three gateway entries").
- Extra error codes for the Settings API beyond D8's eight: `mcp_upstream.conflict` (409), `not_found` (404), `read_only` (409), `invalid` (400).
- The gateway service is always built in the server (records only when there is no file and no fake), so `gateway_upstreams_list` is always in the default tool set (52 to 53).
- In fake mode the fake adapter serves both transports (`http` and `fake`) and finds the server by URL host: `demo.example.internal` is the demo server; any other host is unreachable. So Settings add and Check work in the demo.
- The key check precedes the upstream-existence check: a key that does not list a name gets 403 `gateway.not_allowed` whether or not the server exists (no existence leak); 404 only for a key that lists it or `*`.
- JSON-RPC refusals are HTTP 200 with the envelope in `error.data`; an invalid body is 400 with `-32600`; a refused notification returns the HTTP-status envelope; a non-POST is 405 with `Allow`.
- The default policy is `allowList` with an empty `allowTools` (D5, operator decision pending), not the `readOnly` first written: a server's own `readOnlyHint` is not believed. The demo upstream names `echo` and `stats` in `allowTools`.
- Under readOnly and allowList an unknown tool in `tools/call` is refused.
- `AgentKeyView.upstreams` is optional in the core type, to avoid churn in test fakes.
- A header value missing at call time gives `gateway.upstream_error` naming only the variable; config does not fail for an unset header variable.
- The file format accepts a bare list or `{upstreams}`, YAML or JSON.
- Check results and tool counts are in memory only and reset on restart.
- An upstream JSON-RPC error reply is relayed as is and audited as `failed` with reason `gateway.upstream_error`.
- `Mcp-Session-Id` and `MCP-Protocol-Version` pass through.
- `IP_MCP_UPSTREAMS_CONTROL_PORT` is read from `process.env` in `index.ts`, like the logs control port.
- The amber `warn` tokens are reserved by `check-tokens`, so the `all` policy mark is bold and heavy-bordered, not amber.
- Found by the e2e run: the web client sent POST for a save where the API serves PUT; fixed, with a unit test.
- The demo control port of the fake upstream is 9508, not the 9507 first written in D11: spec 063 (expiry watch) claimed 9507. `IP_MCP_UPSTREAMS_CONTROL_PORT` is 9508 in the demo compose file, `docs/mcp-gateway.md`, the plan and the e2e helper.
