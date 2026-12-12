---
id: TASK-114
title: >-
  Assistant retrieval: the raw question is the search query, so notes about the
  named entity are missed
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-12T03:42:00Z'
updated_date: '2026-12-12T20:19:51Z'
labels:
  - cited-qa
  - assistant
dependencies: []
priority: medium
ordinal: 110000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found 2026-12-12 in live test 2 of assistant tool calling in production. The question named one VM and asked what the notes say about it and what it is doing now. packages/core/src/app/qa-query.ts sends the whole question, word for word, to each knowledge source. The knowledge source ranked notes by the common words of the question. The top results were notes of an unrelated project. A search of the same source for the VM name alone returns eight notes about that VM. None of the eight reached the answer. The answer then stated that no other note names the VM. That statement had no citation and was wrong. The assistant has no tool to search the notes again with its own query. The live half of the answer was correct.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 For a question that names an entity, notes that name the entity reach the sources of the answer
- [ ] #2 A test reproduces the live case: a question with one entity name and common words, against a source that ranks by word match
- [ ] #3 An answer does not state that no further notes exist, and an answer-quality eval case covers this
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 091: search each source with the question plus each known entity name found in it (inventory, catalog, stacks via QaOptions.entityNames), fused by RRF; a prompt rule against claiming no further notes exist; golden-case mustNotContain and a demo eval case. Assistant search tool carded separately. One sonnet dispatch.
<!-- SECTION:PLAN:END -->
