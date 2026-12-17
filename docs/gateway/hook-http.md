# Hook: http

POSTs the message to a webhook you run and takes its answer. Use it for checks that need your own
code: a data-loss scan, a ticket lookup. The message is untrusted data to your webhook, and the
webhook can only narrow: a replaced request is decided by Cedar again and a replaced response still
passes the guard.

Request body: `{ "stage", "upstream", "bundle"?, "message", "request"? }` (`request` is the call a
`response` hook is answering). Answer with a 2xx and one of:

```json
{ "action": "continue" }
{ "action": "replace", "message": { "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": { "name": "echo", "arguments": {} } } }
{ "action": "refuse", "code": "pii", "message": "Contains personal data." }
```

An empty 2xx body is `continue`. A timeout, a non-2xx status, an unreachable server or an answer
that is none of these follows `failMode`.

## Config keys

| Key         | Value                                                                                                                                       |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`        | Lower-case slug, unique among hooks.                                                                                                        |
| `adapter`   | `http`                                                                                                                                      |
| `stage`     | `request` or `response`                                                                                                                     |
| `url`       | The webhook, http or https.                                                                                                                 |
| `timeoutMs` | 100 to 30000; default 3000.                                                                                                                 |
| `failMode`  | `refuse` (default: the call is refused with `gateway.hook_refused`) or `continue`.                                                          |
| `headers`   | Optional `{ name, valueRef: { kind: env, name } }` list for the webhook's own auth; if a variable is not set the hook fails per `failMode`. |
| `upstreams` | Optional scope; `bundles` likewise.                                                                                                         |

## Example

```yaml
hooks:
  - id: pii-check
    adapter: http
    stage: response
    url: https://hooks.example.internal/pii
    timeoutMs: 2000
    failMode: refuse
    headers:
      - name: Authorization
        valueRef: { kind: env, name: IP_HOOK_PII_TOKEN }
```

## How to verify

1. Point `url` at a webhook that answers `{ "action": "refuse", "message": "no" }`: a call is
   answered with `gateway.hook_refused` and the audit shows `hooks: pii-check`.
2. Stop the webhook: with `failMode: refuse` calls are refused; with `continue` they go through.
3. Search the audit log for the webhook's token: it is not there.
