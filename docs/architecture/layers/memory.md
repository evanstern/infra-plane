# Memory

[Back to the layer map](../agent-platform-layers.md). Source: [ADR-0127](../../adr/0127-agent-gateway-and-layer-map.md).

Memory keeps what the system learned across conversations, so it need not be told twice.

## Owner

Core.

## Ports

new memory port, read through the context-source port

- New **memory** port, planned. Reads go through the context-source port ([ADR-0015](../../adr/0015-context-source-port-versions.md)).

## Built today and planned

State: **Missing**.

Missing as a port. Lessons are captured with one confirmation and Undo ([ADR-0051](../../adr/0051-knowledge-capture-approval.md)).
The weekly retrospective ([spec 177](../../retrospective.md)) is the interface later memory and lesson
miners plug into (TASK-210, TASK-212); none of those miners exists yet.

Cards that change this layer:

- TASK-206: the memory port.
- TASK-199: the retrospective.
- TASK-210 to TASK-213: the retrospective miners.
- Open question: where the memory wiki lives. Recommendation: its own git repository, and always confirm at first.

## Reference pattern

- **What the hosted reference service does:** A managed memory service stores and recalls facts for an agent.
- **What infra-plane does:** Infra-plane makes memory a port. A memory service is only an adapter.
- **Where they differ:** Proposed memory is screened by the guard and confirmed by a person.
