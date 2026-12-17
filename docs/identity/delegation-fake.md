# Delegation: fake adapter

For tests and the demo. It makes a token that is a readable string of the subject, actor and
audience, valid for the requested lifetime. It is not a credential: nothing verifies it. It is
refused when `NODE_ENV=production`. See [ADR-0135](../adr/0135-delegation.md).

## Config keys

| Variable                 | Value           |
| ------------------------ | --------------- |
| `IP_DELEGATION_ADAPTERS` | Include `fake`. |

## Example

```sh
IP_DELEGATION_ADAPTERS=fake
```

```yaml
upstreams:
  - name: demo
    url: http://demo.example.internal/mcp
    delegation: { adapter: fake, audience: https://demo.example.internal }
```

## How to verify

Call a tool of `demo` with the demo stack: the upstream sees a bearer token naming the operator and
the agent, and the audit entry holds the adapter `fake`, a token id and the expiry.
