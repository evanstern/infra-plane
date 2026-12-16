---
id: TASK-167
title: 'Citation checker: a verdict at the end of the judge''s reply counts'
status: To Do
assignee: []
created_date: '2026-12-16T05:17:00Z'
labels:
  - qa
  - bug
dependencies: []
priority: medium
ordinal: 146000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Live test 11 (2026-12-15): two citations read 'not verified' although the judge's reply ended in SUPPORTED. fromWord in packages/core/src/app/qa-prompts.ts reads only the first word, so reasoning before the verdict becomes a parse failure.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A reply that reasons first and ends in one clear verdict word gives that verdict
- [ ] #2 A reply with conflicting or no verdict words still reads not verified
<!-- AC:END -->
