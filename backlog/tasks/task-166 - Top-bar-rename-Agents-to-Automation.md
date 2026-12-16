---
id: TASK-166
title: 'Top bar: rename Agents to Automation'
status: In Progress
assignee: []
created_date: '2026-12-16T05:06:50Z'
updated_date: '2026-12-16T15:43:58Z'
labels:
  - declutter
dependencies: []
ordinal: 154000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The operator agreed during the live test of 2026-12-16: the menu name hid schedules, the digest, runbooks and reports. Rename the top bar item and its page heading and breadcrumbs; routes may keep their paths. Decision: docs/decisions/task-158-declutter-plan-runbook.md. Mock-up: docs/design/declutter/round-2/index.html.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The top bar, page heading and breadcrumbs read Automation
- [ ] #2 Existing links to the old paths still work
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 141 (specs/141-automation-rename). Label/heading/breadcrumb rename; paths stay. Dispatch sonnet-implementer.
<!-- SECTION:PLAN:END -->
