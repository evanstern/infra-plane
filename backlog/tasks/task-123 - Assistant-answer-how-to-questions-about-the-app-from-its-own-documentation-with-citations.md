---
id: TASK-123
title: >-
  Assistant: answer how-to questions about the app from its own documentation,
  with citations
status: To Do
assignee: []
created_date: '2026-12-12T04:59:00Z'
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
- [ ] #1 A how-to question about a page or feature of the app gets an answer that cites the app's documentation
- [ ] #2 The documentation the assistant reads ships with the release, so an answer matches the running version
- [ ] #3 A how-to answer names the page where the task is done and can offer to go there
- [ ] #4 An eval case covers the live question: how do I create a schedule
<!-- AC:END -->
