---
id: TASK-103
title: Learned activity baselines for silent-failure detectors
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T00:23:25Z'
updated_date: '2026-12-13T10:42:08Z'
labels:
  - roadmap
  - placeholder
dependencies:
  - TASK-68
ordinal: 102000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Follow-up from TASK-68 (operator Q-B, 2026-12-12: declared now, learned later). Learn each subject's normal activity from stored history and flag a drop, alongside the declared detectors of spec 059. Needs a metrics history store (ADR-0007 reads in place today); settle where history lives in the spec.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A learned detector kind flags a sustained drop against an hour-of-week baseline (median over up to 4 weeks; 2 h under 25%; judges after 14 days, silent while collecting)
- [x] #2 History comes from a metrics-history port (hypervisor RRD, Beszel, own hourly rollups as fallback, fake), first covering instance serves
- [x] #3 A failing learned detector is an Inbox item and is pushed only with push: true
- [x] #4 Settings and the Health report show the baseline chart and serving source; get_detector_baseline ships
- [x] #5 docs/alerts.md and docs/metrics-history.md document it; e2e drops the demo subject and sees the Inbox item with no push
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Lane C wave 5. Spec 130 (specs/130-learned-baselines), ADR-0121. Evan's picks 2026-12-13 06:11Z (all = rec): history read in place with own hourly rollups as fallback; hour-of-week baseline over 4 weeks, flag after 2 h under 25%, judge after 2 weeks; drops to Inbox only, push opt-in.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

e2e learned-baselines.spec.ts green in CI on 46da8faf (PR 143).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Metrics-history port (hypervisor RRD, Beszel stats, own hourly rollups as fallback, fake) and detector kind learned: hour-of-week median baseline over up to 4 weeks, down after 2 h under 25% of usual, judges after 14 days. Failing learned detectors are Inbox items, pushed only with push: true. Settings and Health report show the baseline chart and serving source; get_detector_baseline. Spec 130, ADR-0121 (amends ADR-0030).
<!-- SECTION:FINAL_SUMMARY:END -->
