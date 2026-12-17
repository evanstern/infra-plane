---
id: TASK-225
title: 'First skill job: process downloads on a schedule'
status: To Do
assignee: []
created_date: '2026-12-17T22:35:14Z'
updated_date: '2026-12-17T22:36:58Z'
labels:
  - skill-jobs
dependencies:
  - TASK-221
  - TASK-223
  - TASK-224
ordinal: 203000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
ADR-0137. The operator already runs this as a daily headless Claude Code job on a Mac (process-downloads repo, mac/install-process-downloads.sh): one narrow write command whose decide() rule is READY or HOLD, preflight checks, dry run first, ITEM lines for anything that needs him, notify only new items. Port it: reads through the media-manager port, writes as library.import and arr.rescan plans, preflight reads declared on the schedule, ITEM lines become Needs you items. Grant a standing approval for library.import written as the prototype's decide() rule over the plan evidence; shadow it beside the Mac job and compare each day's would-approve list with the Mac report before promotion. Retire the Mac job (and its share remount helper) only after the operator says so. The skill stays in its own private repo; only config points at it. Live runs need the operator's go-ahead; add the checks to the live test plan.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The skill runs on schedule and its run page shows each release's verdict
- [ ] #2 CONFLICT and TITLE-ONLY releases land in Needs you, never auto-applied
- [ ] #3 Shadow runs beside the Mac job agree with its reports (same READY and HOLD per release) before the operator promotes the grant
- [ ] #4 The Mac job is retired only on the operator's say-so
<!-- AC:END -->
