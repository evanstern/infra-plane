---
id: TASK-219
title: >-
  Skill source: read SKILL.md folders from a git repo, pinned to a commit per
  run
status: To Do
assignee: []
created_date: '2026-12-17T22:34:49Z'
labels:
  - skill-jobs
dependencies:
  - TASK-218
ordinal: 197000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
ADR-0137 decision 1. A skill-source port with a git adapter (repo URL and branch in config, token by secret reference), a local-folder adapter for development, and a fake. Lists skills, reads a skill's files, returns the commit read. Skills stay in the operator's own repo; infra-plane never copies them into its own. Docs page per adapter.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Git, folder and fake adapters pass one contract suite
- [ ] #2 A read returns the skill's files and the commit it came from
- [ ] #3 Config is schema-checked at start, errors name the doc page
<!-- AC:END -->
