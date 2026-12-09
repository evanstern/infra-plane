---
id: TASK-1
title: Decide the citation strategy (ADR-0010)
status: Done
assignee: []
created_date: '2026-12-09T03:48:00Z'
updated_date: '2026-12-09T04:10:00Z'
labels:
  - decision
  - knowledge
dependencies: []
ordinal: 1000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Decide how answers cite sources under ADR-0006 (no vendor lock-in): app-owned chunk ids with post-hoc validation, native provider citations as an optional capability, or both. Record the outcome as ADR-0010.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 ADR-0010 records the citation strategy and its validation method
- [x] #2 ADR-0006 and ADR-0007 references stay consistent with it
<!-- AC:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
ADR-0010 accepted: app-owned [Sn] citation handles, inline markers, three-level validation (handle exists, quote matches, support judged in the background on every answer), visible chip states with stale badges, abstention, native citations deferred as an optional adapter capability. ADR-0006's forward reference now points to ADR-0010.
<!-- SECTION:FINAL_SUMMARY:END -->
