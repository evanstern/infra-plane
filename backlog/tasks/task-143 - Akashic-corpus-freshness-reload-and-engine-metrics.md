---
id: TASK-143
title: Akashic corpus, freshness, reload and engine metrics
status: To Do
assignee: []
created_date: '2026-12-12T10:44:35Z'
labels:
  - roadmap
  - context-engines
milestone: m-2
dependencies:
  - TASK-140
  - TASK-136
  - TASK-139
ordinal: 134000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** The first adapter to report more than search and fetch. The Akashic adapter fills the corpus, freshness, reload and stats capabilities CE-5 defines, and its engine page gains the Corpus tab (repositories with parsers, indexed commit, sync state and entries; the knowledge store; stored documents), a Sync flag when a repository is behind or failed, Resync per repository and Reload all as plans, and the engine's own numbers on Health. An engine whose adapter reports none of these shows no Corpus tab and no change. Adding or removing a repository stays Akashic's own command-line action.

**Depends on.** CE-5 (the ADR), CE-1, CE-4 (Health tab).

From TASK-135 (design round, decision record docs/decisions/task-135-context-engines.md, SPEC.md §7.4). Card CE-8 in docs/design/context-engines/CARDS.md. Write the Spec Kit spec when its turn comes.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 With the Akashic adapter the Corpus tab lists what `list_repos` reports; with `source-mcp` there is no Corpus tab, and the Overview says the engine does not report its corpus.
- [ ] #2 A repository past its limit shows "behind" on its row, on the tab and as the engine's flag in the tree and list.
- [ ] #3 Resync and Reload all each make a plan whose step calls the port's reload; nothing reaches the engine before approval, and the result shows on Changes.
- [ ] #4 Engine metrics show on Health only when the adapter reports stats; a second Akashic instance with no metrics endpoint shows the "not reported" state.
- [ ] #5 A contract test runs every adapter against the new optional calls and passes for an adapter that reports none.
<!-- AC:END -->
