---
id: TASK-144
title: 'Documented by: which engine documents which service'
status: To Do
assignee: []
created_date: '2026-12-12T10:44:36Z'
labels:
  - roadmap
  - context-engines
milestone: m-2
dependencies:
  - TASK-136
ordinal: 135000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The coverage matrix's Documented column can be opened: its heading leads to "Documented by", a section of the Hygiene report that lists services against engines with the count of documents each engine holds about each service. It shows services with no document in any engine and services documented only in an engine labelled personal. The service's Docs tab names the engine of each document.

**Depends on.** CE-1, TASK-46 (matrix and service pages; done), SPEC §17 Q6 and Q13. Related: TASK-114.

From TASK-135 (design round, decision record docs/decisions/task-135-context-engines.md, SPEC.md §7.4). Card CE-9 in docs/design/context-engines/CARDS.md. Write the Spec Kit spec when its turn comes.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The operator has answered SPEC §17 Q13 (how a document is tied to a service), and the spec records the answer before any code.
- [ ] #2 The Documented heading opens the Hygiene report at Documented by; each engine heading opens the engine page and each count opens the service's Docs tab filtered to that engine.
- [ ] #3 A service with no document in any engine shows the gap in words, and the matrix's Documented cell agrees with its row here.
- [ ] #4 An unreachable engine's column shows its last known counts, marked as last known.
<!-- AC:END -->
