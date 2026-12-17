# Model access

[Back to the layer map](../agent-platform-layers.md). Source: [ADR-0127](../../adr/0127-agent-gateway-and-layer-map.md).

Model access is how the system reaches language models. It also screens what goes into and out of the model.

## Owner

Core.

## Ports

LLM provider (ADR-0006); new guard port, also called by the gateway

- LLM provider port with roles and local-only mode ([ADR-0006](../../adr/0006-llm-provider-port.md)).
- **Guard** port ([spec 173](../../../specs/173-guard-port/spec.md)). The gateway calls it too, through a structural copy of the same shape.

## Built today and planned

State: **Partial**.

The provider port has several adapters, roles, and a local-only mode. The guard port screens user
input, tool results, model output and proposed memory, and returns pass, flag or block. It has four
adapters ([heuristic](../../guard/heuristic.md), [http-classifier](../../guard/http-classifier.md),
[llm-judge](../../guard/llm-judge.md) and [fake](../../guard/fake.md)), a chain with a failure mode
per stage, and an eval with a labelled corpus. It is off unless `IP_GUARD` is set. How an operator
uses it: [the guard](../../help/guard.md).

What a verdict does: a flag or block taints the turn. Taint shows on the tool part, the audit rows,
the plan and in policy as `context.taint`, and a tainted plan needs a full approval on its plan
page. The relay in the gateway screens relayed tool results the same way.

Cards that change this layer:

- TASK-202: the guard port (done).

## Reference pattern

- **What the hosted reference service does:** A managed model endpoint with guardrails that filter input and output.
- **What infra-plane does:** Infra-plane keeps the provider as a port with no vendor assumed. The guard is a second port, so a guardrail model is only an adapter.
- **Where they differ:** The guard only raises the bar. A flag or block raises the turn's taint, and a tainted turn's writes always need a person's full approval. No permission comes from a guard verdict.
