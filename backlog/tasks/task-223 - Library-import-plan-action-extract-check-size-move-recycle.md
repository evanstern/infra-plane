---
id: TASK-223
title: 'Library import plan action: extract, check size, move, recycle'
status: To Do
assignee: []
created_date: '2026-12-17T22:35:05Z'
labels:
  - skill-jobs
dependencies:
  - TASK-222
ordinal: 201000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
ADR-0137 decision 8. Plan action library.import through a fixed script on the storage host, run under its own account (ADR-0042 posture). Extracts a release into staging on the same volume, checks the size against the archive listing, moves the largest non-sample video into an existing library folder under the release name, recycles leftovers. Never creates a show or movie folder, never overwrites, never deletes. Evidence: resolver verdict, destination-folder-exists, size check. Paths, share mapping and recycle folder are config; nothing site-specific in the repo.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Fake and SSH adapters pass one contract suite
- [ ] #2 Refuses a missing show folder, an existing target file and a size mismatch, each with its own code
- [ ] #3 Plan evidence carries verdict, folder-exists and size-check fields
<!-- AC:END -->
