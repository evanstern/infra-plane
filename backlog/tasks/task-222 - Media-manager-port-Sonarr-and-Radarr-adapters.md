---
id: TASK-222
title: 'Media-manager port: Sonarr and Radarr adapters'
status: To Do
assignee: []
created_date: '2026-12-17T22:35:01Z'
labels:
  - skill-jobs
dependencies:
  - TASK-218
ordinal: 200000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
ADR-0137 decision 8. ArrPort with Sonarr, Radarr and fake adapters (several instances, URL and key by secret reference): read the queue with tracked state and status messages, resolve a release name to series and episode or movie with a verdict (AGREE, CONFLICT, TITLE-ONLY, NUMBER-ONLY, SEASON-PACK, NO-MATCH) by checking title as well as number, read episode files. Plan actions arr.rescan and arr.queue.remove (with blocklist), non-destructive, standingApprovable.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Sonarr, Radarr and fake pass one contract suite
- [ ] #2 The resolver returns CONFLICT when number and title name different episodes (fixture with a scene/TVDB season mismatch)
- [ ] #3 arr.rescan and arr.queue.remove are plan actions with previews and audit
<!-- AC:END -->
