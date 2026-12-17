---
id: TASK-222
title: 'Media-manager port: Sonarr and Radarr adapters'
status: To Do
assignee: []
created_date: '2026-12-17T22:35:01Z'
updated_date: '2026-12-17T22:36:57Z'
labels:
  - skill-jobs
dependencies:
  - TASK-218
ordinal: 200000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
ADR-0137 decision 8. ArrPort with Sonarr, Radarr and fake adapters (several instances, URL and key by secret reference): read the queue with tracked state, status messages, languages and added time; resolve a release name to series and episode or movie with a verdict (AGREE, CONFLICT, TITLE-ONLY, NUMBER-ONLY, SEASON-PACK, NO-MATCH) and score, checking title as well as number; read episode files and scene-numbering flags. One plan action, arr.rescan, standingApprovable. Queue removal and blocklisting are not in this card.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Sonarr, Radarr and fake pass one contract suite
- [ ] #2 The resolver returns CONFLICT when number and title name different episodes (fixture with a scene/TVDB season mismatch)
- [ ] #3 arr.rescan is a plan action with preview and audit, and declares standingApprovable
<!-- AC:END -->
