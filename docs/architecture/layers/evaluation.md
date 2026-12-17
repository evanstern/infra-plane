# Evaluation

[Back to the layer map](../agent-platform-layers.md). Source: [ADR-0127](../../adr/0127-agent-gateway-and-layer-map.md).

Evaluation measures whether the system does its job. Every later change is judged against it.

## Owner

Core.

## Ports

eval harness (spec 068) extended with task and injection cases

- Eval harness (spec 068) and judge calibration (spec 122).
- Task world factory (spec 170): the isolated world of one task trial, built from fakes.

## Built today and planned

State: **Partial**.

Answer evals, judge calibration and task evals exist (spec 170). A task case runs k trials in an
isolated world of fakes, is graded on the world's end state and on minefields (audit actions that
must never happen), and reports pass@1, pass^k and flips; each failed trial keeps a transcript. There
are no injection evals yet. A weekly retrospective (spec 177) mines the audit log for failed answers
and turned-down tool calls and proposes eval cases; the operator accepts each, and the draft is
reviewed before it joins a set ([the retrospective](../../retrospective.md)).

Cards that change this layer:

- TASK-196, TASK-197, TASK-198: task cases, injection rate, multi-turn and judge rates.
- TASK-199: the retrospective.

## Reference pattern

- **What the hosted reference service does:** A managed evaluation service scores agent runs against test sets.
- **What infra-plane does:** Infra-plane runs its own harness and extends it with task and injection cases.
- **Where they differ:** Evals come first in stage 1, so later layers are measured from the start.
