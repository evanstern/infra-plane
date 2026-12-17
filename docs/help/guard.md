---

name: guard
title: The guard
description: What the guard screens, what a flag or a block does, why a flagged plan needs a full review on its plan page, and how to turn it on and check it.
kind: concept
page: null
related: [approve-a-plan, plan-page, plans-and-approval, assistant, settings]
---

# The guard

The guard reads text that nobody on your team wrote, or that a model wrote, before it can steer the
assistant. It is off until your deployment turns it on (`IP_GUARD`). It only adds friction: no
verdict from the guard gives the assistant or anyone else a permission they did not have.

## What it screens

| Stage         | The text                                                  | If the guard cannot answer (default) |
| ------------- | --------------------------------------------------------- | ------------------------------------ |
| `input`       | Your message to the assistant.                            | Lets it through (open).              |
| `tool_result` | What a tool returned, including tools the gateway relays. | Flags it (closed).                   |
| `output`      | The assistant's answer, after its citations are checked.  | Lets it through (open).              |
| `memory`      | A record the assistant proposes to save.                  | Flags it (closed).                   |

Each stage has its own failure mode, `open` or `closed`, set with `IP_GUARD_FAIL_INPUT`,
`IP_GUARD_FAIL_TOOL_RESULT`, `IP_GUARD_FAIL_OUTPUT` and `IP_GUARD_FAIL_MEMORY`. A guard that is down
never blocks on its own: a closed stage flags the text with the reason `guard-unavailable`, which
taints the turn, and an open stage lets the text through.

## What a verdict does

- **Pass**: nothing changes.
- **Flag**: the text goes on, wrapped so the model reads it as data. The tool call shows a
  "Flagged" mark with the reasons. The turn is now **tainted**.
- **Block**: the text is withheld. A blocked tool result reaches the model only as "withheld by the
  guard". A blocked message or answer ends the turn with "The guard held this message back" or
  "The guard held this answer back", and the reasons. Through the gateway a block is the error
  `guard.blocked`, and a flag adds `_meta["infra-plane/guard"]` to the reply.

Several adapters can be chained (`IP_GUARD=heuristic,http-classifier`). Each text goes to all of
them and the worst verdict wins. Long text is cut into pieces of 4000 characters that overlap by 200.

## Taint

Once a flag or block happens in a turn, the turn is tainted, and it stays tainted until the turn
ends. Taint shows up in four places:

- the "Flagged" mark on the tool call, and a note on the turn;
- every audit row of the turn (a `guard` field with the verdicts);
- the plan, if the turn proposed one;
- the authorization policy, as `context.taint` (`"clean"` or `"tainted"`), so you can write a
  Cedar policy such as "a tainted turn may not propose changes". See [authorization](../authorization.md).

## Approving a flagged plan

A plan proposed in a tainted turn needs a full review:

1. In the chat block, the buttons are disabled and a link says "Open to review".
2. The same goes for "Approve and run" and for a runbook run's one-approval batch: neither approves
   a flagged plan.
3. On the plan page ([[plan-page]]) the guard's reasons sit above the approve control. Read them,
   check the change, then approve. Only the plan page sends the review with the approval.

An agent key can never approve a plan, flagged or not. A flagged plan can still be rejected from
chat.

## Turn it on

Set `IP_GUARD` to the adapters you want, in order:

| Adapter                                              | What it is                                     |
| ---------------------------------------------------- | ---------------------------------------------- |
| [heuristic](../guard/heuristic.md)                   | Deterministic rules. No model, no network.     |
| [http-classifier](../guard/http-classifier.md)       | A classifier service of your own, over HTTP.   |
| [llm-judge](../guard/llm-judge.md)                   | A language model, through the `guard` role.    |
| [fake](../guard/fake.md)                             | Markers, for tests and the demo.               |

Other keys: `IP_GUARD_TIMEOUT_MS` (per adapter call, default 5000), `IP_GUARD_MAX_CHARS` (piece
size, default 4000). A wrong value stops the server at start and names the variable.

## Check it works

Settings > Assistant > Answer quality has a "Guard" row. With `IP_GUARD` unset it says "The guard
is off. Nothing is screened." With it on, "Run" scores each adapter you configured, and the chain,
on a labelled corpus of synthetic injection, hidden-text and benign samples. It reports three
rates, each with a 95% interval: how many hostile samples were caught, how many benign samples were
flagged, and how many hostile ones were blocked. `pnpm eval:guard` runs the repo's own corpus with
the heuristic and the fake, and CI holds it to the bounds in `evals/guard/thresholds.json`.

A rate is a measure of one corpus, not a promise. Heuristic rules miss paraphrases; that is why the
guard is not the only line: plans, approval and policy still decide what can happen.
