# Agent runtime

[Back to the layer map](../agent-platform-layers.md). Source: [ADR-0127](../../adr/0127-agent-gateway-and-layer-map.md).

The agent runtime runs the loop where a model reads a request, picks tools, reads results and answers. It also decides where agent-written code may run.

## Owner

Core.

## Ports

agent-runtime (ADR-0008); new sandbox port

- agent-runtime port ([ADR-0008](../../adr/0008-agent-runtime-port.md), ADR-0072).
- New **sandbox** port ([ADR-0136](../../adr/0136-sandbox-port.md)): built, with fake, Proxmox LXC, container (gVisor) and Firecracker microVM adapters; see [docs/sandbox](../../sandbox/README.md).

## Built today and planned

State: **Partial**.

The core owns the chat tool loop ([ADR-0023](../../adr/0023-core-owned-chat-tool-loop.md)). Agent runtimes plug in behind the agent-runtime port. A sandbox port runs plan config checks in a throwaway, policed, audited container; running agent-written code in it is not offered yet.

Cards that change this layer:

- TASK-207, TASK-208, TASK-209: the sandbox port and its adapters.
- TASK-201: the chat loop calls tools through the gateway like any other agent.
- The sandbox needs the guard (TASK-202) and policy over tool calls (TASK-203) first.

## Reference pattern

- **What the hosted reference service does:** A managed agent runtime hosts the agent loop and offers an isolated place to run code.
- **What infra-plane does:** Infra-plane keeps the loop in the core and puts any runtime behind a port. A sandbox is a separate port with several adapters.
- **Where they differ:** Infra-plane does not host agents for others. The sandbox does not exist yet, and it ships only after the guard and tool-call policy.
