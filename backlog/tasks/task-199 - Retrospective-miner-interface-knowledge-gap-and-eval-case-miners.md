---
id: TASK-199
title: 'Retrospective: miner interface, knowledge-gap and eval-case miners'
status: To Do
assignee: []
created_date: '2026-12-16T23:29:24Z'
labels:
  - agent-gateway
  - stage-1
  - retrospective
dependencies:
  - TASK-196
priority: medium
ordinal: 177000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A core job reads a window of audit rows through the record store and proposes knowledge back. Code finds the patterns; the draft model role only words them. Every proposal cites its audit rows by sequence number and hash. Proposals land in the Inbox as a weekly retrospective; tainted ones always need confirmation and are screened. First miners: knowledge gaps (abstained or unsupported answers grouped by topic) and eval cases (failed answers and rejected tool turns).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A RetrospectiveMiner interface exists, miners on or off in config
- [ ] #2 Knowledge-gap and eval-case miners propose Inbox items that cite audit rows by seq and hash
- [ ] #3 Accepting an eval-case proposal adds a draft golden case
- [ ] #4 Proposals from tainted turns always wait for confirmation
<!-- AC:END -->
