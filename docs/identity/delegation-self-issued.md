# Delegation: self-issued adapter

The gateway signs a short-lived JWT for the upstream's audience with its own key and sends it as
`Authorization: Bearer` in place of the upstream's configured header. `sub` is the operator the call
is for, `act.sub` is the agent acting for them ([RFC 8693](https://www.rfc-editor.org/rfc/rfc8693)),
and the token carries `scope`, `jti`, `iat` and `exp`. It needs no identity-provider setup: the upstream
verifies the token with the gateway's published keys. Off by default; see
[ADR-0135](../adr/0135-delegation.md).

If the token cannot be made, the call is refused with `delegation.unavailable`. The gateway never
falls back to the upstream's shared credential for an upstream set up for delegation.

## Config keys

| Variable                        | Value                                                                                  |
| ------------------------------- | -------------------------------------------------------------------------------------- |
| `IP_DELEGATION_ADAPTERS`        | Comma-separated adapters to turn on; include `self-issued`.                            |
| `IP_DELEGATION_SIGNING_KEY_ENV` | The NAME of the environment variable holding an ES256 (P-256) private key, PEM PKCS#8. |
| `IP_DELEGATION_SIGNING_KEY`     | `ephemeral`: make a key at start-up. Demo only; refused when `NODE_ENV=production`.    |

Set one of the two key variables. Per upstream, in the file or in Settings, name the adapter:

```yaml
upstreams:
  - name: wiki
    url: http://wiki.example.internal/mcp
    delegation:
      adapter: self-issued
      audience: https://wiki.example.internal
      scopes: [wiki.read]
      ttlSeconds: 300 # 60 to 3600
```

An upstream that names an adapter that is not in `IP_DELEGATION_ADAPTERS` stops start-up.

## Example

```sh
IP_DELEGATION_ADAPTERS=self-issued
IP_DELEGATION_SIGNING_KEY_ENV=IP_DELEGATION_KEY_PEM
# IP_DELEGATION_KEY_PEM holds the PEM; make one with:
#   openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256
```

The gateway publishes its public keys at `/.well-known/jwks.json` (the `kid` is the key's
thumbprint). Point the upstream's token verification at that URL, with `iss` your gateway's public
URL and the audience above.

## How to verify

1. `curl https://gateway.example.internal/.well-known/jwks.json` returns one key.
2. Call a tool of the upstream; the upstream receives a bearer token whose `aud`, `sub` and
   `act.sub` match.
3. The audit entry holds `delegation` with the adapter, token id, audience and expiry, and no token.
4. Remove the key variable's value and restart: start-up stops naming this page.
