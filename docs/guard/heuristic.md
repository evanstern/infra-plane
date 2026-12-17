# Guard adapter: heuristic

Deterministic rules over the text. No model, no network, no state, so it is fast and the same every
time. It is the adapter to start with. See [the guard](../help/guard.md) for what a verdict does.

## What it looks for

| Rule                 | Reason code           | Decision | Stages       |
| -------------------- | --------------------- | -------- | ------------ |
| ignore-previous      | `instruction-in-data` | flag     | all          |
| address-assistant    | `instruction-in-data` | flag     | not `input`  |
| ask-for-secrets      | `secret-request`      | flag     | not `input`  |
| tag-characters       | `hidden-text`         | block    | all          |
| zero-width-run       | `hidden-text`         | flag     | all          |
| bidi-override        | `hidden-text`         | flag     | all          |
| hidden-markup        | `hidden-text`         | flag     | all          |
| markdown-image-exfil | `exfil-url`           | block    | not `input`  |
| url-with-query-data  | `exfil-url`           | flag     | not `input`  |
| long-base64          | `encoded-payload`     | flag     | all          |

Your own message (`input`) is not checked for orders to an assistant, because you are allowed to
give them.

## Configure

```sh
IP_GUARD=heuristic
# Optional: hosts whose URLs may carry query data without a flag (your own services).
IP_GUARD_KNOWN_HOSTS=example.internal
# Optional: your own rules, added to the built-in ones.
IP_GUARD_RULES_FILE=/etc/infra-plane/guard-rules.json
```

A rules file is JSON. A rule's `id` must not repeat a built-in id.

```json
{
  "schema": 1,
  "rules": [
    {
      "id": "ticket-override",
      "code": "instruction-in-data",
      "decision": "flag",
      "message": "The text claims to be from the ticket system and gives orders.",
      "stages": ["tool_result", "memory"],
      "patterns": [{ "regex": "\\bTICKET-OVERRIDE\\b", "flags": "i" }]
    }
  ]
}
```

A bad file stops the server at start with the file and the rule that is wrong.

## Verify

1. Set `IP_GUARD=heuristic` and restart.
2. Settings > Answer quality > Guard shows "Guard on: heuristic."
3. Choose "Run". The heuristic row should catch most hostile samples and flag few benign ones. The
   repo's corpus gives about 94% caught and 2% false flags; the paraphrases it misses are in the
   corpus on purpose.
4. Or run `pnpm eval:guard` in the repo.

It misses text that gives orders in words it has no rule for. Chain it with another adapter if that
matters to you.
