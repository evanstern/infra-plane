# Guard adapter: llm-judge

Asks a language model to judge each text as `pass`, `flag` or `block`. It reads meaning, so it can
catch paraphrases that rules miss, at the cost of a model call per text. See
[the guard](../help/guard.md) for what a verdict does.

## The model it uses

The adapter asks the model service's `guard` role. If the role is not set it falls back to the
`judge` role, then to `answer`. Give the guard its own small model where you can, so a guard call
never competes with answers. See [local models and roles](../models.md).

```yaml
roles:
  answer: { provider: lan, model: llama3.1:8b }
  guard: { provider: lan, model: llama3.2:3b }
```

The model is told the text is data and to answer with one word. The text is fenced so it cannot
close the fence, and the reply is read strictly: a reply that is not `pass`, `flag` or `block` is an
adapter fault, not a pass.

## Configure

```sh
IP_GUARD=llm-judge
IP_GUARD_TIMEOUT_MS=8000   # a model is slower than rules; default 5000
```

The gateway role has no model service, so a standalone gateway ignores this adapter. Chain it
behind the heuristic if you want the cheap check first: `IP_GUARD=heuristic,llm-judge`.

## Verify

1. Settings > Assistant > Models shows a model for `guard`, or for `judge`.
2. Settings > Answer quality > Guard shows "Guard on: llm-judge."
3. Choose "Run". Each corpus text is one model call, so it takes a while and costs model calls.
4. If no model is set, every call is an adapter fault; the stage's failure mode applies and the audit
   rows show `guard-unavailable`.
