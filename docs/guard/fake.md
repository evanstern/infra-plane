# Guard adapter: fake

Verdicts by marker strings, for tests and the demo. It reads no network and holds no state. The
server refuses it when `NODE_ENV=production`. See [the guard](../help/guard.md) for what a verdict
does.

## Markers

| Text holds        | Verdict |
| ----------------- | ------- |
| `[[guard:block]]` | block   |
| `[[guard:flag]]`  | flag    |
| anything else     | pass    |

## Configure

```sh
IP_GUARD=fake
```

## Verify

1. Restart with `IP_GUARD=fake`. Settings > Answer quality > Guard shows "Guard on: fake."
2. In a demo conversation, make a tool return a note that contains `[[guard:flag]]`. The tool call
   shows "Flagged", and a plan proposed after it opens "Open to review".
3. `[[guard:block]]` in a tool result withholds it from the model.

Its row in `pnpm eval:guard` checks the plumbing only: the run appends the flag marker to every
hostile sample, so the fake scores 100% by construction and says nothing about detection.
