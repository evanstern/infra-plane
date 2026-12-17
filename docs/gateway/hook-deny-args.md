# Hook: deny-args

Refuses a call whose arguments match a rule: a JSON pointer (RFC 6901) into the call's `arguments`
and a regular expression. A string is matched as it is; any other value is matched as its JSON
text. A pointer that does not exist does not match. Stage `request` only. The refusal names the
rule's position and pointer, never the value that matched.

## Config keys

| Key         | Value                                                                                                              |
| ----------- | ------------------------------------------------------------------------------------------------------------------ |
| `id`        | Lower-case slug, unique among hooks.                                                                               |
| `adapter`   | `deny-args`                                                                                                        |
| `stage`     | `request`                                                                                                          |
| `rules`     | A list of `{ pointer: "/path/0/name", pattern: "regex" }`; the pattern must compile and is at most 200 characters. |
| `upstreams` | Optional scope; `bundles` likewise.                                                                                |

A pattern that does not compile, or a hook with stage `response`, stops start-up with a message
naming this page. Keep patterns simple: a pattern is run on every matching call.

## Example

```yaml
hooks:
  - id: no-system-paths
    adapter: deny-args
    stage: request
    rules:
      - { pointer: /path, pattern: "^/etc/" }
      - { pointer: /files/0/name, pattern: "[Ss]ecret" }
```

## How to verify

1. Call a tool with `{ "path": "/etc/hosts" }`: the answer is `gateway.hook_refused`
   (`-32001`) naming rule 1, and the server never sees the call.
2. Call it with `{ "path": "/srv/data" }`: it goes through.
3. The Audit entry of the refusal shows `hooks: no-system-paths` and the reason
   `gateway.hook_refused`; the arguments are not stored.
