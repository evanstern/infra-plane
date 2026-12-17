# Evaluation

[Back to the layer map](../agent-platform-layers.md). Source: [ADR-0127](../../adr/0127-agent-gateway-and-layer-map.md).

Evaluation measures whether the system does its job. Every later change is judged against it.

## Owner

Core.

## Ports

eval harness (spec 068) extended with task and injection cases

- Eval harness (spec 068) and judge calibration (spec 122).

## Built today and planned

State: **Partial**.

Answer evals and judge calibration exist. There are no task or injection evals.

Cards that change this layer:

- TASK-196, TASK-197, TASK-198: task cases, injection rate, multi-turn and judge rates.
- TASK-199: the retrospective.

## Reference pattern

- **What the hosted reference service does:** A managed evaluation service scores agent runs against test sets.
- **What infra-plane does:** Infra-plane runs its own harness and extends it with task and injection cases.
- **Where they differ:** Evals come first in stage 1, so later layers are measured from the start.
