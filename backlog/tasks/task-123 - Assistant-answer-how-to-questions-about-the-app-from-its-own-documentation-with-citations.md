---
id: TASK-123
title: >-
  Assistant: answer how-to questions about the app from its own documentation,
  with citations
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T04:59:00Z'
updated_date: '2026-12-13T04:29:36Z'
labels:
  - assistant
  - cited-qa
dependencies: []
priority: medium
ordinal: 119000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Operator idea 2026-12-12, live test 5. The documents that describe how each page works, the tools and the how-to guides of this app should be context for the assistant. A question such as how can I do X should get a cited answer. Evidence from the same session: the question how do I create a schedule got no answer and no tool call. Today the assistant reads the operator's knowledge sources and live state, and neither holds the app's own documentation. Open design points for the spec: which documents count (the docs folder, page help, operation descriptions), how they reach the assistant (a bundled knowledge source under ADR-0011, or a tool), and how a documentation citation is shown beside note and live citations.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A how-to question about a page or feature of the app gets an answer that cites the app's documentation
- [x] #2 The documentation the assistant reads ships with the release, so an answer matches the running version
- [x] #3 A how-to answer names the page where the task is done and can offer to go there
- [x] #4 An eval case covers the live question: how do I create a schedule
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 096 revision 2 (Evan's answer 2026-12-13: docs as an obsidian-style wiki with front matter and an index, read through tools). ADR-0081 Accepted. docs/help wiki (INDEX + 30 notes); WikiPort + packages/wiki-folder; docs_index/docs_search/docs_read read operations, docs_read cites as a document with the app version; rule 12; passive source removed; demo eval how-to-create-schedule through the tool path. One sonnet dispatch per revision.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
2026-12-13: revision 1 (passive source) replaced by revision 2 per Evan's card answer. Doc citations show freshness 'unknown' (no current-version lookup for tool documents). Front matter lists are inline because biome reformats block lists. Follow-up: configured wikis (IP_WIKIS).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The assistant answers how-to questions from the app's own docs. docs/help is a wiki (INDEX plus 30 notes, front matter, wikilinks, checked by a test) behind a WikiPort with a folder adapter (packages/wiki-folder). The read tools docs_index, docs_search and docs_read are in every base tool set. A docs_read result cites as an App docs document at the app version. Prompt rule 12 says to look it up, cite, name the page and offer to go there. The demo eval how-to-create-schedule goes through the tool path. ADR-0081 Accepted on Evan's 2026-12-13 answer. PR 131.
<!-- SECTION:FINAL_SUMMARY:END -->
