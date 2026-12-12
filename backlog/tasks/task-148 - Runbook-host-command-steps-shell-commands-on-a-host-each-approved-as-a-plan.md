---
id: TASK-148
title: 'Runbook host-command steps: shell commands on a host, each approved as a plan'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-12T20:00:07Z'
updated_date: '2026-12-12T20:33:19Z'
labels:
  - roadmap
  - slice
dependencies:
  - TASK-77
ordinal: 139000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Evan's pick 2026-12-12 on the TASK-77 card (What may a runbook cell run?): Tools plus host commands. A runbook step may run a shell command on a host over SSH host access, each approved as a plan. Spec 119, ADR-0075 (amends ADR-0042's no-arbitrary-command rule for this one path).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Spec 119, ADR-0075. ADR-0073 and 0074 flipped to Accepted on Evan's card picks 2026-12-12 19:58Z (own repo list per agent key; Markdown fenced cells; tools plus host commands).

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->
