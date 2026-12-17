# Agent platform layers

Infra-plane maps to eleven layers of a hosted agent platform. Each layer has one owner and named
ports. The source of truth is [ADR-0127](../adr/0127-agent-gateway-and-layer-map.md).

## The eleven layers

| Layer                                      | Owner                   | Ports                                                                 | Today   |
| ------------------------------------------ | ----------------------- | --------------------------------------------------------------------- | ------- |
| [Agent runtime](layers/agent-runtime.md)   | Core                    | agent-runtime (ADR-0008); new sandbox port                            | Partial |
| [Model access](layers/model-access.md)     | Core                    | LLM provider (ADR-0006); new guard port, also called by the gateway   | Partial |
| [Tool gateway](layers/tool-gateway.md)     | Gateway                 | caller auth, upstream (ADR-0070); tool search; hooks                  | Partial |
| [Policy](layers/policy.md)                 | Both (gateway and core) | authorization (ADR-0100), one policy set, evaluated where the call is | Partial |
| [Identity](layers/identity.md)             | Gateway                 | caller auth; new delegation port; credential broker (ADR-0101)        | Partial |
| [Human approval](layers/human-approval.md) | Core                    | plan gate (ADR-0009); notifier (ADR-0030)                             | Built   |
| [Knowledge](layers/knowledge.md)           | Knowledge engines       | context-source (ADR-0015); parsing and indexes live in the engines    | Partial |
| [Memory](layers/memory.md)                 | Core                    | new memory port, read through the context-source port                 | Missing |
| [Observability](layers/observability.md)   | Both (core and gateway) | OTLP spans (ADR-0111), linked by trace id across the two              | Built   |
| [Evaluation](layers/evaluation.md)         | Core                    | eval harness (spec 068) extended with task and injection cases        | Partial |
| [Governance](layers/governance.md)         | Both (core and gateway) | one hash-chained audit chain each, linked by trace id                 | Built   |

"Today" is Built, Partial or Missing, from the ADR context table. Each layer page names the
board cards (TASK-196 to TASK-215) that change it.

## Core, gateway and knowledge engines

```mermaid
flowchart LR
  Agent[Agents and chat] --> GW[Gateway]
  GW --> Up[Upstream tool servers]
  GW -->|infra-plane MCP server is one upstream| Core[Core]
  Core -->|chat loop calls tools via| GW
  Core --> KE[Knowledge engines]
```

The core keeps plans, approvals, records, the Inbox, knowledge and memory, the UI and the chat.
The gateway owns caller auth, the guard, policy on tool calls, tool search and bundles, hooks,
rate limits, delegation, the upstream registry and its own audit chain. Knowledge engines own
parsing and indexes.

## Three stages

1. **Stage 1.** The ADR, this map, and the eval cards, so every later change is measured.
2. **Stage 2.** `packages/gateway`, still mounted in today's process. The image gains `IP_ROLE`
   (`all` by default, `app` or `gateway`), so the halves can already run as two containers.
3. **Stage 3.** When the first outside agent uses the gateway as its front door, it runs as its
   own container. Infra-plane registers as an upstream. This supersedes ADR-0012 decision 2.

## The import rule

Code in `packages/gateway` imports only `packages/contracts` and its own port packages. It never
imports core domain code. CI checks this. It keeps stage 3 a deployment change, not a rewrite.

## The guard rule

The guard screens user input, tool results, model output and proposed memory or knowledge. Its
verdicts are pass, flag or block. A flag or block raises the turn's taint. Taint never falls
within a turn. A tainted turn's writes always need a person's full approval. Nothing that reads
untrusted text grants a permission. The guarantees stay in deterministic code: the operation
registry, input schemas, policy and the plan gate.

## Degraded mode

When the gateway is unreachable, the chat still answers from knowledge sources and says that
tools are unavailable. Nothing is retried as a write.
