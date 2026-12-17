---
id: TASK-220
title: 'Agent runtime port: attach a skill to a task, and an agent.run job kind'
status: To Do
assignee: []
created_date: '2026-12-17T22:34:53Z'
labels:
  - skill-jobs
dependencies:
  - TASK-218
  - TASK-219
ordinal: 198000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
ADR-0137 decisions 2, 3 and 7. capabilities() gains skills: native | inline | none; submit accepts a skill attachment. Hermes declares native. New record-class job kind agent.run: schedule names skill, runtime, task text, parameters, agent key, wall-clock limit and plan cap; no overlapping runs per schedule. The run records skill id, source and commit. Schedules UI can create one.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 agent.run is in the job registry as a record kind
- [ ] #2 A schedule with a skill refuses to save on a runtime whose skills capability is none
- [ ] #3 A run page shows the skill and commit it ran
- [ ] #4 A schedule does not start a run while its last run is working
<!-- AC:END -->
