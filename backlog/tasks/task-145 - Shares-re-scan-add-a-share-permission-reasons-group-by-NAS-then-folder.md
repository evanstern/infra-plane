---
id: TASK-145
title: 'Shares: re-scan, add a share, permission reasons, group by NAS then folder'
status: In Progress
assignee: []
created_date: '2026-12-12T10:48:14Z'
updated_date: '2026-12-12T10:48:46Z'
labels:
  - storage
  - feedback
dependencies: []
ordinal: 126000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Evan's feedback from live testing (2026-12-12 10:09Z): the Shares list shows only some shared folders (the NAS read account sees only shares it may read), a change to a share was not picked up, and there is no way to refresh or add one. Shares should be grouped by NAS instance, then folder.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Shares can be re-scanned on demand from the UI and by an operation, and the last scan time is shown
- [ ] #2 An operator can declare (add) a share by name per NAS instance; a declared share the read account cannot see shows a clear permission reason and how to fix it
- [ ] #3 The Shares list is grouped by NAS instance, then by shared folder
- [ ] #4 A change to a share on the NAS shows after a re-scan
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Spec 082 (specs/082-shares-rescan-and-grouping). Operator feedback 2026-12-12 10:09Z via coordinator.
<!-- SECTION:NOTES:END -->
