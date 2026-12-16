---
id: TASK-170
title: >-
  Storage: the pools source in the Estate shows its pools, and an unknown state
  says why
status: To Do
assignee: []
created_date: '2026-12-16T05:17:00Z'
labels:
  - storage
  - ux
dependencies: []
priority: medium
ordinal: 149000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Live test 18 (2026-12-15): the Estate page of a hypervisor pool source says '0 shares' and offers to add a share, which that source cannot have. Its pools appear only in the Storage report. In that report the State of every volume and share reads 'unknown' with no reason.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The Estate page of a pool source lists its pools with size and use, and offers no share form
- [ ] #2 An unknown state shows its reason
<!-- AC:END -->
