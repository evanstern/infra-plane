---
id: TASK-225
title: 'First skill job: process downloads on a schedule'
status: To Do
assignee: []
created_date: '2026-12-17T22:35:14Z'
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
ADR-0137. Port the operator's download-processing skill to infra-plane tools: reads through the media-manager port, writes as library.import, arr.rescan and arr.queue.remove plans. Schedule it (for example every 30 minutes) on the chosen runtime. Grant a standing approval for library.import where verdict is AGREE, the episode or movie is missing, the folder exists and sizes match; shadow it, then promote with the operator. Everything else lands in Needs you. The skill stays in its own private repo; only config points at it. Live runs need the operator's go-ahead; add the checks to the live test plan.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The skill runs on schedule and its run page shows each release's verdict
- [ ] #2 A shadow week's would-approve record is reviewed with the operator before promotion
- [ ] #3 CONFLICT and TITLE-ONLY releases land in Needs you, never auto-applied
<!-- AC:END -->
