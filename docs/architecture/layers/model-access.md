# Model access

[Back to the layer map](../agent-platform-layers.md). Source: [ADR-0127](../../adr/0127-agent-gateway-and-layer-map.md).

Model access is how the system reaches language models. It also screens what goes into and out of the model.

## Owner

Core.

## Ports

LLM provider (ADR-0006); new guard port, also called by the gateway

- LLM provider port with roles and local-only mode ([ADR-0006](../../adr/0006-llm-provider-port.md)).
- New **guard** port, planned. The gateway calls it too.

## Built today and planned

State: **Partial**.

The provider port has several adapters, roles, and a local-only mode. There is no guard.

Cards that change this layer:

- TASK-202: the guard port. It screens user input, tool results, model output and proposed memory or knowledge, and returns pass, flag or block.

## Reference pattern

- **What the hosted reference service does:** A managed model endpoint with guardrails that filter input and output.
- **What infra-plane does:** Infra-plane keeps the provider as a port with no vendor assumed. The guard is a second port, so a guardrail model is only an adapter.
- **Where they differ:** The guard only raises the bar. A flag or block raises the turn's taint, and a tainted turn's writes always need a person's full approval. No permission comes from a guard verdict.
