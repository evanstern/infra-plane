---
id: TASK-142
title: 'Add engine: adapter form, test search, plan'
status: To Do
assignee: []
created_date: '2026-12-12T10:44:34Z'
labels:
  - roadmap
  - context-engines
milestone: m-2
dependencies:
  - TASK-141
ordinal: 133000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** From the list the operator adds an engine without editing a file: pick an adapter, fill the form drawn from that adapter's own schema, verify with a test search that shows what answered and what the adapter reports, then make a plan. The plan writes the entry to the in-app layer and reloads the sources with no restart. There is no field for a token: the form offers a picker of secret reference names.

**Depends on.** CE-6.

From TASK-135 (design round, decision record docs/decisions/task-135-context-engines.md, SPEC.md §7.4). Card CE-7 in docs/design/context-engines/CARDS.md. Write the Spec Kit spec when its turn comes.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The form's fields, limits and messages come from the adapter's schema, and match `docs/mcp-sources.md` for `source-mcp`; a name that is taken, built in or `new` is refused before the plan.
- [ ] #2 The test search runs on the server with the secret the reference names, reports search, fetch and the capabilities found, and saves nothing.
- [ ] #3 Applying the plan makes the engine appear in the list and be searched by the next question with no restart; the plan page shows the new entry as a diff over the file's entries.
- [ ] #4 The token never appears in the form, the plan, the audit log or anything the assistant can read; the assistant can fill the form and name a reference only.
- [ ] #5 A second instance of the Akashic adapter can be added through the same page.
<!-- AC:END -->
