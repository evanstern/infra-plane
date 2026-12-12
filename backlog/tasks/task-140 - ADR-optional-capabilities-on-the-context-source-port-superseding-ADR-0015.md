---
id: TASK-140
title: 'ADR: optional capabilities on the context-source port, superseding ADR-0015'
status: To Do
assignee: []
created_date: '2026-12-12T10:44:33Z'
labels:
  - roadmap
  - context-engines
milestone: m-2
dependencies: []
ordinal: 131000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** One accepted ADR restates ADR-0015 in full and adds optional calls to the context-source port, each reported through `capabilities()` so that an adapter without one still works and the page leaves its section out: a corpus listing with freshness per collection, a reload of one collection or all, engine-side stats, and a write of one approved item. It says which are called only from a plan step, that reading an engine's metrics endpoint is an adapter detail behind stats, and what `capabilities()` returns for an engine that cannot be reached. ADR-0015's status becomes "Superseded by" the new number. The card exists because a port contract is made binding; it carries no adapter code.

**Depends on.** None. Informs CE-8. Related: TASK-53 (capture; done), TASK-4 (write-back decision; done).

From TASK-135 (design round, decision record docs/decisions/task-135-context-engines.md, SPEC.md §7.4). Card CE-5 in docs/design/context-engines/CARDS.md. Write the Spec Kit spec when its turn comes.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A new ADR in `docs/adr/` in the README's format, accepted by the operator, with ADR-0015 marked superseded and the index updated.
- [ ] #2 Every new call is optional, has a deadline, never throws for "unsupported", and has a stated `capabilities()` field; the three built calls are unchanged.
- [ ] #3 The ADR states that reload and write run only as plan steps (ADR-0009) and decides SPEC §17 Q17 (whether capture goes through `write`).
- [ ] #4 The TypeScript contract file for the port is updated to match, with no adapter implementing the new calls yet and all existing tests passing.
<!-- AC:END -->
