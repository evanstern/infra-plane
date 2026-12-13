---
id: TASK-157
title: Akashic adapters read an empty tag lookup as no entries
status: Done
assignee:
  - '@claude'
created_date: '2026-12-13T22:23:44Z'
updated_date: '2026-12-13T22:26:23Z'
labels:
  - akashic
  - bug
dependencies: []
priority: high
ordinal: 145000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Akashic answers get_knowledge_by_tag with {"entries": null} when no entry carries the tag. catalog-akashic (headersByTag) and knowledge-akashic (idsByUrn) refuse anything but a list with Invalid ('returned no entries list'), so production could not list an empty catalog or add its first service (found 2026-12-13 seeding the household services, infinitynode.media TASK-163).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 catalog-akashic treats entries: null as an empty list (list, get and the first put work on an empty catalog)
- [x] #2 knowledge-akashic treats entries: null as no ids
- [x] #3 Tests cover entries: null in both adapters
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
catalog-akashic headersByTag and knowledge-akashic idsByUrn now treat entries: null as an empty list (non-record or non-array non-null stays Invalid); fakes gain nullWhenEmpty; tests added; pnpm check green.
<!-- SECTION:FINAL_SUMMARY:END -->
