# Hook: header-inject

Adds headers to the call sent to the server, each valued from an environment variable named in the
file. Use it to pass a team or tenant marker, or a per-server credential that must not live in the
server's own headers. Stage `request` only. The value is read at the moment of a call and appears in
no log, no audit entry and no error. If a variable is not set the call is refused with
`gateway.hook_refused`, naming the variable and nothing else.

## Config keys

| Key         | Value                                                                         |
| ----------- | ----------------------------------------------------------------------------- |
| `id`        | Lower-case slug, unique among hooks.                                          |
| `adapter`   | `header-inject`                                                               |
| `stage`     | `request` (the only stage this adapter runs at)                               |
| `headers`   | A list of `{ name, valueRef: { kind: env, name: VARIABLE } }`.                |
| `upstreams` | Optional: only calls to these servers. `bundles`: only through these bundles. |

## Example

```yaml
hooks:
  - id: team-marker
    adapter: header-inject
    stage: request
    upstreams: [wiki]
    headers:
      - name: X-Team
        valueRef: { kind: env, name: IP_HOOK_TEAM }
```

## How to verify

1. Set `IP_HOOK_TEAM` and call a tool on the server. The server (or its access log) sees `X-Team`.
2. The Audit entry of the call shows `hooks: team-marker` and no header value.
3. Unset the variable and call again: the call is refused with `gateway.hook_refused` and the
   message `Header variable not set: IP_HOOK_TEAM`.
