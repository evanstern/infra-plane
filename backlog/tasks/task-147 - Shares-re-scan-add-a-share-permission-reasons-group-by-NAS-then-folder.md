---
id: TASK-147
title: 'Shares: re-scan, add a share, permission reasons, group by NAS then folder'
status: Done
assignee: []
created_date: '2026-12-12T13:18:36Z'
updated_date: '2026-12-12T13:18:45Z'
labels:
  - storage
  - feedback
dependencies: []
priority: medium
ordinal: 138000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Evan's feedback from live testing (2026-12-12 10:09Z): the Shares list shows only some shared folders (the NAS read account sees only shares it may read), a change to a share was not picked up, and there is no way to refresh or add one. Shares should be grouped by NAS instance, then folder.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Shares can be re-scanned on demand from the UI and by an operation, and the last scan time is shown
- [x] #2 An operator can declare (add) a share by name per NAS instance; a declared share the read account cannot see shows a clear permission reason and how to fix it
- [x] #3 The Shares list is grouped by NAS instance, then by shared folder
- [x] #4 A change to a share on the NAS shows after a re-scan
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 082. D1 root cause and fix in deviations.md (DSM session kept for the process life; no re-scan). Port gains accessMode/account/refresh/permissionFix; service gains per-instance joined scan, rescan, declared shares (storage-share record over the file's shares, merged by name), reasons; storage_rescan read operation; API per D6; web: /estate/shares, /estate/shares/:instance, tree and breadcrumbs, Settings; fake with hidden declared share and controls; docs; unit, server, web and e2e tests.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Spec 082 (specs/082-shares-rescan-and-grouping). Operator feedback 2026-12-12 10:09Z via coordinator.

Proof: e2e/storage.spec.ts (4 new tests: grouping and breadcrumb, hidden declared share reason then grant and re-scan, change after re-scan with Last scanned moving, add and remove a share); full e2e 208 passed; unit tests packages/core/test/storage-shares.test.ts, storage-operations.test.ts, packages/storage-synology/test/adapter.test.ts, apps/server/test/storage-api.test.ts, apps/web/test/shares-pages.test.tsx. Card renumbered to TASK-147 (id clash with the clock time-bomb card TASK-146 on main; originally TASK-145 vs the backup skip-list card).

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Found and fixed why a NAS change was missed (the adapter kept one DSM session and mode for the process life; there was no re-scan), added Re-scan (UI, storage_rescan, POST /api/storage/rescan) with last and next scan times, declared shares (file shares: layered with storage-share records) with permission reasons and File Station note, and grouped Shares by instance then folder in the page, tree and breadcrumbs. See specs/082-shares-rescan-and-grouping/deviations.md.
<!-- SECTION:FINAL_SUMMARY:END -->
