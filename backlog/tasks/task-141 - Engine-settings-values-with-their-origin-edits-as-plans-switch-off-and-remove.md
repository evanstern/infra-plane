---
id: TASK-141
title: >-
  Engine settings: values with their origin, edits as plans, switch off and
  remove
status: To Do
assignee: []
created_date: '2026-12-12T10:44:34Z'
labels:
  - roadmap
  - context-engines
milestone: m-2
dependencies:
  - TASK-136
ordinal: 132000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The Settings tab shows every value of an engine, the endpoint URL included, with where it comes from (file entry and key, environment variable, in app, default), and lets the operator change one. An edit makes a plan that writes to an in-app layer over the file or the environment and takes effect with no restart; the file is never rewritten, and "Reset to the file" removes the in-app value. The token is shown and changed only as a secret reference name. Remove switches an engine off in the in-app layer; an engine configured in the environment can only be switched off. "Runs on" links an engine to the stack that runs it, and that stack's Overview gains the "Serves knowledge" card. This changes spec 071 decision D8, and the card's spec says so.

**Depends on.** CE-1; TASK-125 and ADR-0043 (configuration layering, secrets by reference; done; named TASK-113 in the brief); TASK-44 (secret names; done).

From TASK-135 (design round, decision record docs/decisions/task-135-context-engines.md, SPEC.md §7.4). Card CE-6 in docs/design/context-engines/CARDS.md. Write the Spec Kit spec when its turn comes.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Every effective value carries its origin; a value set in app wins over the file or the environment until it is reset, and the file on disk is byte-for-byte unchanged by any plan.
- [ ] #2 Changing the deadline or the results kept applies on the next search with no restart, and the applied plan shows on the engine's Changes tab.
- [ ] #3 No schema, record, plan, view, log line or audit entry holds a token value; the token row offers only a picker of reference names, and a reference whose secret is missing puts that engine in a named state and stops nothing else.
- [ ] #4 Remove on a file-configured engine and Switch off on Akashic each make a plan; after it is applied answers stop searching the engine, past citations of it read as gone, and Switch on restores it.
- [ ] #5 Whether these writes are plans or audited record operations follows the operator's answer to SPEC §17 Q15; the spec records it before any code.
<!-- AC:END -->
