---
id: TASK-10
title: Give node status, VM lock and agent-key state a design-system family
status: In Progress
assignee: []
created_date: '2026-12-09T07:52:00Z'
updated_date: '2026-12-09T16:13:00Z'
labels: []
dependencies: []
ordinal: 9000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Follow-up from TASK-9 (PR #7); starts after TASK-9 merges. The Signal state table (apps/web/app/lib/states.ts, 28 entries) has no family for three values the UI shows, so they still use stock shadcn badges: node status online/offline/unknown (inventory page), the VM locked: <lock> tag (inventory and VM detail pages), and agent-key Active/Revoked (agent-keys page). T034 of specs/002-design-system was ticked with this exception recorded. Operator decided 2026-12-09 to card it.

Spec: specs/004-state-families
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 states.ts has families for node status, VM lock and agent-key status, each state with an icon, a label and a rung
- [ ] #2 scripts/check-tokens.mjs passes with the new entries, including the rung-gap and colour-reservation checks
- [ ] #3 No stock badge remains in apps/web/app/routes; the /design gallery shows the new families in both themes and the greyscale strip
<!-- AC:END -->
