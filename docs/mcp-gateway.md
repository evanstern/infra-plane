# MCP auth gateway: put internal MCP servers behind infra-plane

Many internal MCP servers have no authentication of their own. The gateway makes infra-plane their
front door: an agent connects to infra-plane with an agent key, and infra-plane relays the call to
the server, checks the key, applies a tool policy and writes an audit entry for every message
(ADR-0070; spec `specs/077-mcp-auth-gateway/`). It is a proxy only: the upstream's tools are not
re-exported inside infra-plane's own tool set (that is a later card, TASK-102).

```
agent  --Bearer ipk_...-->  infra-plane  /mcp/gateway/<name>  -->  internal MCP server (no auth)
```

- Route: `ALL /mcp/gateway/:upstream`, Streamable HTTP, one JSON-RPC message per POST. It is a
  separate route from `/mcp` (infra-plane's own tools).
- Caller: an agent key (`Authorization: Bearer ipk_...`). An operator session cookie alone is
  refused. An OIDC access-token adapter is a later adapter behind the same port.
- Closed by default: a key reaches only the servers it lists.

## A real server needs the operator's go-ahead

Do not point the gateway at a real internal server until the operator has said so for that server.
Development and tests use the in-process demo upstream (`IP_MCP_UPSTREAMS=fake`) and a local fixture
server only. Everything below uses placeholders; replace them in deployment configuration, never in
this repository.

## Configuration

| Variable                        | What it does                                                                                                                                                                           |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `IP_MCP_UPSTREAMS_FILE`         | Path of a YAML or JSON file that lists the servers (the baseline). Optional: servers can also be added only in the app (Settings, MCP servers).                                        |
| `IP_MCP_UPSTREAMS`              | Demo only: `fake` serves one built-in upstream, `demo`, in process. Not allowed with `IP_MCP_UPSTREAMS_FILE` or when `NODE_ENV=production`.                                            |
| `IP_MCP_UPSTREAMS_CONTROL_PORT` | Demo only, with `IP_MCP_UPSTREAMS=fake`: a port (the demo compose file uses 9508) that makes the demo upstream slow or down and lists what reached it.                                 |
| Header variables                | One environment variable per secret header, named in the file or in the app. The value lives in your deployment config (from your vault); infra-plane stores only the variable's name. |

The file is the baseline and the app overrides it field by field (ADR-0043): a server from the file
shows "from config" in Settings; an operator can change its policy or disable it, and **Reset**
returns it to the file's values. The app cannot delete a file entry. A server added in the app
exists only in the app, and Reset removes it.

### The file format

A list of servers, or an object with an `upstreams` list. Every key except `name` and `url` is
optional.

```yaml
upstreams:
  - name: wiki # lower-case slug: a-z, 0-9, -; at most 40 characters. The path is /mcp/gateway/wiki
    url: http://wiki-mcp.example.internal:8080/mcp
    transport: http # only "http" (Streamable HTTP) today
    description: Team wiki tools
    enabled: true # false keeps the entry but refuses calls
    timeoutMs: 15000 # 100 to 120000; default 15000
    policy: allowList # allowList (default) | readOnly | all
    allowTools: [search_pages] # named tools are allowed under every policy; the default is none
    headers: # sent to the server on every call
      - name: Authorization
        valueRef: { kind: env, name: IP_MCP_WIKI_TOKEN } # the NAME of an environment variable
```

A header's value is never in the file, the app, an API response, a log line or an audit entry. If the
variable is not set, Settings shows the header as "missing" and the server's status as
`header-missing:<NAME>`; **Check** reports it before connecting, and a call fails with
`gateway.upstream_error` naming the variable. Start-up does not fail for a missing variable.

## Tool policy

Upstream tools carry no effect class, so the gateway gates on what it can see.

| Policy                | A call to a tool is allowed when                                                                   |
| --------------------- | -------------------------------------------------------------------------------------------------- |
| `allowList` (default) | the tool is in `allowTools`. With no `allowTools` (the default) no tool is callable.               |
| `readOnly`            | the tool's `tools/list` entry has `annotations.readOnlyHint: true`, or the tool is in `allowTools` |
| `all`                 | always. Settings shows a warning badge.                                                            |

A server's own `readOnlyHint` is not believed by default, so a newly added server exposes no tools
until the operator names them. `readOnly` ("Trust the server's read-only marks" in Settings) and
`all` are explicit opt-ins. Check in Settings shows each tool's `readOnlyHint` as a hint only, with
an Allow button that adds the tool to `allowTools`.

`tools/list` replies are filtered to the tools the policy allows, so a caller never sees a tool it
cannot call. The gateway keeps each server's tool list for 60 seconds to decide: if a server flips a
tool's `readOnlyHint`, calls are refused within a minute. Under `readOnly`, a server that never sets
`readOnlyHint` needs `allowTools` (or `all`).

Methods that pass: `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`,
`resources/list`, `resources/read`, `prompts/list`, `prompts/get`. Anything else is refused with
JSON-RPC `-32601`. Server-initiated requests (sampling, elicitation) and SSE progress notifications
are not relayed; if a server answers with an SSE stream, the final response is returned.

## Key scoping

An agent key has an optional `upstreams` list of server names, or `*` for all. Set it on the Agent keys
section of Settings (Access tab) ("MCP servers") or in `POST /api/agent-keys` as `{"name": "...", "upstreams": ["wiki"]}`. No list
means no server: the gateway is closed by default. A key may reach only enabled servers it lists.

A key also has an optional `prRepos` list that narrows `IP_AGENT_PR_REPOS` for `forge_open_fix_pr`; it is
refused when saved with a repository outside that list (`docs/agent-fix-pull-requests.md`, which also lists
the paths an agent may never change).

| Situation                                                   | Answer                                                                                                     |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| No bearer, or an invalid or revoked key                     | 401 `unauthenticated`                                                                                      |
| Session cookie, no bearer                                   | 401 `unauthenticated`                                                                                      |
| The key does not list the server (whether or not it exists) | 403 `gateway.not_allowed`                                                                                  |
| The server is not known, or is disabled (key lists it)      | 404 `gateway.unknown_upstream` / `gateway.upstream_disabled`                                               |
| Tool not allowed by the policy                              | JSON-RPC error `-32001`, `gateway.tool_not_allowed` in `error.data`                                        |
| Method not relayed                                          | JSON-RPC error `-32601`, `gateway.method_not_allowed`                                                      |
| Guard blocked an input request (2026-07-28)                 | JSON-RPC error `-32001`, `guard.blocked`                                                                   |
| Task handle not given to this caller (2026-07-28)           | JSON-RPC error `-32001`, `gateway.task_not_yours`                                                          |
| Server down, slow or erroring                               | JSON-RPC error with `gateway.upstream_unreachable`, `gateway.upstream_timeout` or `gateway.upstream_error` |

## Audit

Every message writes one entry on the `gateway` surface: the key, `gateway.<method>`, the server,
the tool, resource or prompt name when there is one, the outcome (`succeeded`, `refused` with a code,
or `failed`) and the duration. Arguments and results are **not** stored; a SHA-256 of the arguments is,
so repeated calls can be matched. The Audit page has a "Surface: Gateway" filter, and
`query_audit` takes `surface=gateway`.

## Protocol versions

`/mcp` and `/mcp/gateway/:upstream` serve two eras of the MCP protocol on the same URLs. There is
no setting; each request is judged by itself.

- **2025 era** (`2025-03-26` to `2025-11-25`): `initialize`, sessions, `ping`. Nothing changed for
  these clients.
- **2026-07-28**: no handshake and no session. Every request carries `_meta` with
  `io.modelcontextprotocol/protocolVersion` (and client capabilities and info), and a `Mcp-Method`
  header, plus `Mcp-Name` for `tools/call`, `resources/read` and `prompts/get`.
  `server/discover` lists the supported versions, capabilities and identity. A request that names
  a version this build does not serve is answered `-32022` with the versions it does.

The gateway, for a 2026-07-28 caller:

| Topic         | Behaviour                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Headers       | `MCP-Protocol-Version`, `Mcp-Method` and `Mcp-Name` must match the body. A difference or a missing one is HTTP 400, `-32020`, `gateway.header_mismatch`, audited as refused.                                                                                                                                                                                                                                                         |
| Methods       | `server/discover`, `tools/list`, `tools/call`; `tasks/get` and `tasks/update` when the upstream advertises the Tasks extension. Others (`ping`, `initialize`, `resources/*`, `subscriptions/listen`) are HTTP 404, `-32601`.                                                                                                                                                                                                         |
| More input    | An upstream's `input_required` result is relayed unchanged. The text of each input request passes the guard (when one is set up): a block replaces the result with `guard.blocked`. Each hop is one audit entry with outcome `input_required` and the kinds of request, never their text. The retry carrying `inputResponses` is an ordinary call and the tool policy decides it again.                                              |
| Task handles  | A handle in a `tools/call` result is recorded for the caller it was returned to, for the result's TTL or 24 hours. Another caller's `tasks/get` or `tasks/update` is refused as `gateway.task_not_yours` and audited. The handle itself is passed through unchanged and is stored only as a hash.                                                                                                                                    |
| Cache fields  | Relayed lists and `server/discover` carry `cacheScope: "private"` (they are filtered per caller) and the upstream's `ttlMs`, at most 60 seconds.                                                                                                                                                                                                                                                                                     |
| Trace context | `traceparent` and `tracestate` are read from `_meta`, or the HTTP header when `_meta` has none, recorded on the audit entry so the exported spans join the caller's trace, and passed to a 2026-07-28 upstream in `_meta`.                                                                                                                                                                                                           |
| Upstream era  | The first 2026-07-28 request to an upstream, and each Check, sends one `server/discover`. A reply naming a 2026 version means the upstream is spoken to statelessly; a method-not-found or other error means 2025 handling as before. The result shows as "Protocol" in the server's Settings row and is forgotten when the address changes. A 2026-07-28 request to a 2025 upstream is answered `-32022` listing the 2025 versions. |

`/mcp` (infra-plane's own tools) answers 2026-07-28 requests with `resultType: "complete"`,
`serverInfo` in the result's `_meta`, and a deterministic `tools/list` with `ttlMs: 60000` and
`cacheScope: "private"`. The details and where this build differs from the published text are in
`specs/175-mcp-2026-07-28/deviations.md`.

## Network isolation

The gateway authenticates and audits; it cannot stop other routes to an upstream. For the guarantee
"reachable only through infra-plane", the deployment must make it true:

- Put each internal MCP server on a network only infra-plane can reach (a private Docker network
  shared with infra-plane and nothing else, or a firewall rule that allows only infra-plane's address).
- Do not publish the server's port on the host, and do not put it behind a reverse proxy that agents use.
- Keep the URL in the file or in Settings on that private network.
- Rotate or remove any credential the server had before; the gateway's key is now the only way in.

## AI-guided setup checklist

An assistant helping an operator set this up should work through these steps and stop where marked.

1. Ask which internal MCP servers should sit behind the gateway. For each, get its URL on the private
   network and whether it needs a header (a token) to talk to it. **Stop and ask before contacting
   any real server.** Never ask for or write a token value; ask for the environment variable's name.
2. Choose a lower-case name per server (`a-z`, `0-9`, `-`).
3. Write the file (above) with placeholders replaced by the operator's own values, or add each server
   in Settings, MCP servers. Set `IP_MCP_UPSTREAMS_FILE` and the header variables in the deployment
   configuration, with values from the vault.
4. Press **Check** on each server. Read the tools it lists and which ones the policy allows. For a
   tool that changes state, decide with the operator whether it goes in `allowTools`; name every tool the agent may call in `allowTools`
   and keep the default `allowList` policy unless told otherwise; `readOnly` trusts the server's own marks. Do not use `all` without an explicit decision.
5. Create one agent key per agent in the Agent keys section of Settings, listing only the servers that agent needs.
6. Point the MCP client at `<IP_PUBLIC_URL>/mcp/gateway/<name>` with `Authorization: Bearer <key>`.
7. Confirm in the Audit page (Surface: Gateway) that the first calls appear, then do the network
   isolation steps above.

`gateway_upstreams_list` (a read operation in the default agent tool set) lets the assistant answer
"which MCP servers are behind the gateway" with each server's policy and status. The edits are
operator-only: `gateway_upstream_set`, `_disable`, `_enable` and `_reset`.

## Pass-through tools

The assistant and agent keys can use an upstream's tools as infra-plane tools named
`ext.<server>.<tool>` (on `/mcp` and to the model: `ext_<server>_<tool>`).

- **Offer them.** In Settings -> MCP servers, turn on "Offer to the assistant" for a tool the policy
  already allows, and pick its effect. `change` (default) makes every call a plan the operator
  approves; `read` runs at once, so only choose it for a tool you know is safe. A server's own
  `readOnlyHint` is not believed. A tool whose input schema is not an object schema is not offered
  and Settings says why.
- **Who sees them.** The in-app assistant sees offered tools under "Tools here", grouped by server.
  An agent key sees them on `/mcp` only when its tool set has `ext:*` or `ext:<server>` (the key
  form's "Pass-through tools" field) and its `upstreams` names the server. The default tool set has
  none. With no gateway configured there are none.
- **Calls and audit.** Calls use the gateway relay in process, so policy and audit match the
  gateway route; the entry names the surface (`assistant` or `mcp`) and the operation. A change
  call proposes an `ext.call` plan (no inverse, unguarded) and runs only after approval.
- **Results.** Untrusted data: a flat JSON array shows as a table (200 rows), anything else as text
  (32 KB, with a notice). The tool set is fixed for the turn, so a result cannot add or call tools.
- **Limits.** Arguments are checked against the tool's schema (a JSON Schema subset) before relay;
  errors are `ext.not_offered`, `ext.schema_invalid`, `ext.arguments_invalid`. In-process calls
  send no `initialize`, so servers that require a session are not supported.

## Not in this card

stdio servers (run a stdio-to-HTTP bridge on the private network), OIDC access tokens as the caller
(a later adapter behind `GatewayCallerAuthPort`).
