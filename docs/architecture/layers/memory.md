# Memory

[Back to the layer map](../agent-platform-layers.md). Source: [ADR-0127](../../adr/0127-agent-gateway-and-layer-map.md).

Memory keeps what the system learned across conversations, so it need not be told twice.

## Owner

Core.

## Ports

memory port, read through the context-source port

- **Memory** port (`MemoryPort`, [ADR-0134](../../adr/0134-memory-wiki.md)): propose, get, list, accept, drop, renew, undo, expire, search. Adapters: **git** (a repository of its own, one commit per change) and **fake**.
- Reads go through the context-source port ([ADR-0015](../../adr/0015-context-source-port-versions.md)): the `memory` source serves accepted notes only and is opt-in for agents and schedules.

## Built today and planned

State: **Built**.

Notes are proposed by the assistant (`memory_propose`, which files a pending note and nothing more), an
agent or an operator, screened by the guard's `memory` stage, and accepted or dropped by an operator
with one confirmation and Undo for 15 minutes ([ADR-0051](../../adr/0051-knowledge-capture-approval.md)).
Only accepted notes are read back; they expire after 180 days unless renewed. The Memory page, the
Inbox kinds `memory.proposed` and `memory.expiring`, and Settings > Assistant > Memory are the
operator's surfaces. See [the memory docs](../../memory/README.md).

The retrospective memory miner (spec 185, TASK-212) files stable facts from the audit log as pending
notes with provenance; accepting stays the operator's ([memory miner](../../retrospective/memory.md)).

Still open: an external memory-service adapter and embedding search over notes.

Cards that change this layer:

- TASK-206: the memory port and the memory wiki.
- TASK-199: the retrospective.
- TASK-210 to TASK-213: the retrospective miners.

## Reference pattern

- **What the hosted reference service does:** A managed memory service stores and recalls facts for an agent.
- **What infra-plane does:** Infra-plane makes memory a port. A memory service is only an adapter.
- **Where they differ:** Proposed memory is screened by the guard and confirmed by a person.
