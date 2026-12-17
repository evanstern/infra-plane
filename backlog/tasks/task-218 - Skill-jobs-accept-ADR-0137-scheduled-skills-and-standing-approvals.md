---
id: TASK-218
title: 'Skill jobs: accept ADR-0137 (scheduled skills and standing approvals)'
status: In Progress
assignee: []
created_date: '2026-12-17T22:34:21Z'
updated_date: '2026-12-17T22:36:59Z'
labels:
  - skill-jobs
dependencies: []
ordinal: 196000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Record how a skill (a SKILL.md folder, such as the operator's download-processing skill) runs as an infra-plane scheduled job, and the posture change the operator chose on 2026-12-17 ('Auto-apply safe cases by policy'): a schedule may apply narrow, opt-in, non-destructive plans under a standing approval written in Cedar, shadow mode first. ADR-0137 amends ADR-0100 and the scheduler's no-change rule for this one path.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 ADR-0137 written and indexed
- [x] #2 Follow-up cards for the skill source, agent.run job kind, Claude Agent SDK adapter, media-manager port, library import action, standing approvals and the first skill job are on the board
- [ ] #3 Operator accepts ADR-0137 (status Accepted)
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-17: ADR-0137 drafted by the orchestrating session as the decision record for the operator's 2026-12-17 card choice ('Auto-apply safe cases by policy'); no implementer dispatch, since this card carries no spec implementation. Cards TASK-219..225 created. Status Proposed until the operator accepts it on the PR.

2026-12-17 22:40Z: operator pointed to the updated process-downloads repo (Mac installers: daily headless Claude Code run with pd-tool as the only write path). ADR-0137 context and decisions 3, 7, 8 revised to follow it: no recycle or queue removal in the unattended path, prototype's decide() rule as evidence fields, preflight and only-new notifications. Cards 221, 222, 223, 225 updated.
<!-- SECTION:NOTES:END -->
