---
id: TASK-176
title: 'Fix clock-shift CI: engines citations test mixes a pinned clock with real time'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-16T05:32:51Z'
updated_date: '2026-12-16T05:34:53Z'
labels:
  - ci
  - tests
dependencies: []
ordinal: 155000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The clock shift CI job (+3 days step) fails on main since about 2026-12-15T12:00Z in packages/core/test/engines-service.test.ts, test 'citations in 7 days': docsRow.lastSearch is undefined. Root cause: the engine calls are recorded through service.observe(), whose clock is pinned to 2026-12-10T12:00Z, but the test reads them back through a second service on the real clock (and the Q&A harness also runs on the real clock). The service only lists calls newer than clock() minus ENGINE_CALL_KEEP_MS (8 days), so once real time plus the shift passes 2026-12-18T12:00Z the pinned-time calls fall out of the window. Without a shift the test would start failing on 2026-12-18. The production code is right; the test breaks docs/testing.md rule 1 (inject one clock into everything the test builds).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The test injects the one pinned setup clock into the Q&A harness and reads the list through that same service
- [x] #2 engines-service.test.ts passes unshifted, at CLOCK_SHIFT_MS +2 hours and +3 days, and at a +30 day shift
- [x] #3 pnpm test passes for packages/core
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. In the 'citations in 7 days' test, pass the setup's pinned clock to makeQa instead of new Date().
2. Drop the second real-clock service and call service.list() on the setup service, so every record and read share one clock.
3. Verify unshifted, +2h, +3d and +30d shifts, then the packages/core suite.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5

Served model read from the implementer's hand-back report; its transcript file was not reachable from this cloud session. Reproduced the failure locally at +3 days on origin/main 65d5ae31 before the fix. After: engines-service.test.ts 22/22 unshifted and at +2h, +3d, +30d; packages/core 3359 passed, 11 skipped; typecheck and biome clean.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The citations test recorded engine calls on the setup's pinned clock (2026-12-10T12:00Z) but read them through a second service on the real clock, so they fell out of the 8-day call window once real time plus the CI shift passed 2026-12-18T12:00Z (from 2026-12-15T12:00Z at +3 days). The test now injects the one pinned clock into the Q&A harness and reads through the same service. No production code changed.
<!-- SECTION:FINAL_SUMMARY:END -->
