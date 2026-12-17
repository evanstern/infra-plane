# Knowledge

[Back to the layer map](../agent-platform-layers.md). Source: [ADR-0127](../../adr/0127-agent-gateway-and-layer-map.md).

Knowledge is what the system reads to answer questions. Answers carry citations back to the source.

## Owner

Knowledge engines.

## Ports

context-source (ADR-0015); parsing and indexes live in the engines

- Context-source port ([ADR-0015](../../adr/0015-context-source-port-versions.md)).
- Citations and provenance ([ADR-0010](../../adr/0010-citation-strategy.md), [ADR-0050](../../adr/0050-sentence-provenance.md)).

## Built today and planned

State: **Partial**.

Sources are queried in place. The core copies no knowledge. Citations are validated at three levels.
A weekly retrospective (spec 177) groups unanswered questions by topic and proposes a research item;
the operator writes the knowledge ([the retrospective](../../retrospective.md)). Its lessons miner
(spec 182) proposes a lesson when one operation keeps resolving one alert; accepting only opens the
lesson capture review, and the operator's confirmation there writes it
([lessons](../../retrospective/lessons.md)). Its runbook-drafts miner (spec 183) proposes a draft
runbook for a sequence an operator repeats by hand; accepting only opens the Runbook change review,
and the operator's confirmation there opens the draft pull request
([runbook drafts](../../retrospective/runbook-drafts.md)). Its policy-hints miner (spec 184) suggests
a Cedar permit for a request denied again and again, or notes a plan approved unchanged every time;
accepting only marks the hint noted and never writes a policy
([policy hints](../../retrospective/policy-hints.md)). Its memory miner (spec 185) files stable facts
from the audit log as pending memory notes; the operator accepts or drops each one, and nothing is
accepted automatically ([memory miner](../../retrospective/memory.md)).

The Akashic source carries Akashic's page locator (`akashic:<entry id>#page=<n>`) into citations when Akashic has parsed a stored document into passages (enabled on the Akashic side with `AKASHIC_DOCPARSE`); entry hits and their citations are unchanged.

Cards that change this layer:

- TASK-214: parsing and index work in a knowledge engine such as Akashic, not in the core.

## Reference pattern

- **What the hosted reference service does:** A managed knowledge base ingests documents and builds its own index.
- **What infra-plane does:** Infra-plane queries sources where they live. Parsing and indexes belong to the knowledge engines.
- **Where they differ:** The core keeps no copy of the knowledge.
