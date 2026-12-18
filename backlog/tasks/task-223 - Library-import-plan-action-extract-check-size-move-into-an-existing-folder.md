---
id: TASK-223
title: 'Library import plan action: extract, check size, move into an existing folder'
status: To Do
assignee: []
created_date: '2026-12-17T22:35:05Z'
updated_date: '2026-12-17T22:36:58Z'
labels:
  - skill-jobs
dependencies:
  - TASK-222
ordinal: 201000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
ADR-0137 decision 8. Plan action library.import through a fixed script on the storage host, run under its own account (ADR-0042 posture), so nothing depends on a desktop's mounted shares. Extracts a release into staging on the same volume, checks the size against the archive listing, moves the largest non-sample video into an existing library folder under the release name. Never creates a show or movie folder, never overwrites, never deletes, never recycles. Evidence computed while planning, reproducing the operator's prototype rule: idle, arrWarning, language, videoBytes, verdict, score, missing, folderExists, sizeCheck, and for title-less names stuckSample, arrMatchedSame, sceneNumbering, daysAfterAiring. Paths and share mapping are config; nothing site-specific in the repo.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Fake and SSH adapters pass one contract suite
- [ ] #2 Refuses a missing show folder, an existing target file and a size mismatch, each with its own code
- [ ] #3 Plan evidence carries every field named in ADR-0137 decision 8, each with a fixture test
<!-- AC:END -->
