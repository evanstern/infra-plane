# Hook: fake

For tests and the demo. It continues every call, or refuses every call with a fixed message. It
does nothing else, and it is the adapter to use when you want to see how a refusal looks to an
agent and in the audit.

## Config keys

| Key         | Value                                                    |
| ----------- | -------------------------------------------------------- |
| `id`        | Lower-case slug, unique among hooks.                     |
| `adapter`   | `fake`                                                   |
| `stage`     | `request` or `response`                                  |
| `action`    | `continue` (default) or `refuse`                         |
| `message`   | Optional text of the refusal (at most 200 characters).   |
| `upstreams` | Optional scope; `bundles` likewise.                      |

## Example

```yaml
hooks:
  - id: closed-for-maintenance
    adapter: fake
    stage: request
    upstreams: [demo]
    action: refuse
    message: The demo server is closed for maintenance.
```

## How to verify

Call any tool on `demo`: the answer is `gateway.hook_refused` with the message above, the demo
server receives no `tools/call`, and the Audit entry shows `hooks: closed-for-maintenance`.
