# OAuth callers

Lets an agent or client call the gateway with an OAuth access token from your identity provider
instead of an agent key. Off by default; agent keys (`ipk_...`) keep working beside it. See
[ADR-0135](../adr/0135-delegation.md) and [the gateway](../mcp-gateway.md).

A bearer token that does not start with `ipk_` and has the shape of a JWT is checked against the
issuer: signature (keys from the issuer's JWKS), `iss`, `aud`, `exp` and `nbf` (60 seconds of skew).
The caller is `oauth:<sub>`. The servers it may reach come from a claim of the token (default
`mcp_upstreams`, a list or a space-separated string); a token without the claim reaches none.
Cedar still decides every call.

## Config keys

| Variable                           | Value                                                                                    |
| ---------------------------------- | ---------------------------------------------------------------------------------------- |
| `IP_GATEWAY_OAUTH`                 | `on` to turn it on; `off` (default).                                                     |
| `IP_GATEWAY_OAUTH_ISSUER`          | Required when on. The issuer URL (`iss`); https when `NODE_ENV=production`.              |
| `IP_GATEWAY_OAUTH_AUDIENCE`        | The gateway's resource URL a token's `aud` must name. Default `IP_PUBLIC_URL`.           |
| `IP_GATEWAY_OAUTH_JWKS_URL`        | Where the issuer's keys are. Default: read from the issuer's discovery document.         |
| `IP_GATEWAY_OAUTH_UPSTREAMS_CLAIM` | The claim naming reachable servers. Default `mcp_upstreams`.                             |
| `IP_GATEWAY_OAUTH_SCOPES`          | Scopes listed as `scopes_supported` in the protected-resource metadata (space or comma). |

A key set while `IP_GATEWAY_OAUTH` is not `on` stops start-up with a message naming this page.

## Protected-resource metadata

With it on, the gateway serves [RFC 9728](https://www.rfc-editor.org/rfc/rfc9728) metadata at
`/.well-known/oauth-protected-resource` and at
`/.well-known/oauth-protected-resource/mcp/gateway/<server>` (and `.../bundle/<name>`). A `401` from
an MCP endpoint carries `WWW-Authenticate: Bearer resource_metadata="<url>"`, so an MCP client finds
the authorization server by itself. A token whose `aud` is the endpoint's own resource URL is also
accepted.

## Example

```sh
IP_GATEWAY_OAUTH=on
IP_GATEWAY_OAUTH_ISSUER=https://auth.example.internal/realms/ops
IP_GATEWAY_OAUTH_AUDIENCE=https://gateway.example.internal
IP_GATEWAY_OAUTH_SCOPES="mcp:tools"
```

In the identity provider, map a claim `mcp_upstreams` (for example `wiki notes`) into the access
token of the agent's client, and set the token's audience to the gateway's URL.

## How to verify

1. `curl https://gateway.example.internal/.well-known/oauth-protected-resource` returns
   `authorization_servers` holding your issuer.
2. A call to `/mcp/gateway/wiki` without a token answers `401` with `resource_metadata` in the
   `WWW-Authenticate` header.
3. A call with a valid token for a server named in the claim answers; for a server not named, it is
   refused. Settings, MCP servers, "Callers and delegation" shows OAuth callers as `on`.
4. The audit entry of a call names the caller `oauth:<sub>`; the token is never stored.
