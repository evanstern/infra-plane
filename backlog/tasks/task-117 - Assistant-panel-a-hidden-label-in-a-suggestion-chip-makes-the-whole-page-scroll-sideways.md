---
id: TASK-117
title: >-
  Assistant panel: a hidden label in a suggestion chip makes the whole page
  scroll sideways
status: Done
assignee:
  - '@claude'
created_date: '2026-12-12T04:46:00Z'
updated_date: '2026-12-12T20:10:52Z'
labels:
  - bug
  - web
dependencies: []
priority: medium
ordinal: 113000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Found 2026-12-12 in live test 4, on a VM page with the assistant docked. The page scrolled sideways by about 380 px, and down by the height of the horizontal scrollbar. Cause, measured in the browser: EffectMark (packages/ui/src/components/ds/effect-mark.tsx) holds a span with class sr-only, which is absolutely positioned. The suggestion strip scrolls sideways but is not a positioned element. The assistant panel is sticky, so the panel is the containing block of the span. The span of a chip that lies outside the visible strip escapes the clip of the strip and widens the page. The fault shows only when the strip holds more chips than fit, as on a VM page.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A page whose suggestion strip holds more chips than fit does not scroll sideways
- [x] #2 The spoken label of each effect mark stays available to a screen reader
- [x] #3 A browser test covers a strip with more chips than fit and checks the page width
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/097-panel-chip-overflow: make the suggestion strip a containing block; audit other scrolling strips; e2e page-width check.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Dispatch: tier=sonnet pinned=sonnet served=claude-sonnet-5-5

Strip and every overflow-x-auto wrapper made relative; e2e at 1440 fails without the fix (1823 > 1440) and passes with it; check 332/332 with Docker.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The assistant's suggestion strip (and every other horizontally scrolling wrapper) is now a containing block, so the sr-only label inside each effect mark is clipped by the strip instead of widening the page. Labels stay in the accessibility tree; a unit test and a 1440/390 e2e page-width check cover it.
<!-- SECTION:FINAL_SUMMARY:END -->
