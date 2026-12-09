---
id: TASK-10
title: Give node status, VM lock and agent-key state a design-system family
status: In Progress
assignee: []
created_date: '2026-12-09T07:52:00Z'
updated_date: '2026-12-09T16:47:00Z'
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
- [x] #4 Spec phase: Foundational (Blocking Prerequisites)
- [x] #5 Spec phase: User Story 1 - Read node status at a glance (Priority: P1)
- [x] #6 Spec phase: User Story 2 - See which VMs are locked and why (Priority: P1)
- [x] #7 Spec phase: User Story 3 - Tell active keys from revoked ones (Priority: P2)
- [x] #8 Spec phase: User Story 4 - The gallery shows the new families (Priority: P2)
- [ ] #9 Spec phase: Polish & Cross-Cutting Concerns
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Worktree deviation (2026-12-09): the harness refused writes under the root's .worktrees/, so the task worktree lives in the orchestrator session's isolation root at .claude/worktrees/gracious-wright-4f9e90/.worktrees/task-10 (moved with git worktree move). Branch and base are unchanged.
OC-2 (2026-12-09): the operator approved the proposed families as written in specs/004 spec.md (Node offline is pale red, and offline joins the reserved danger list; VM lock is locked plus unlocked with a detail prop; Agent key revoked is neutral pale).
Dispatch grouping (2026-12-09): A = phase 1; B = phases 2-4 (small route edits); C = phase 5; phase 6 is orchestrator verification.
Advisor: phase=unscheduled-spec-review served=claude-fable-5-2 outcome=adopted

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch A (phase 1, T001-T006) landed in db1d42a: token check PASS with 35 entries in 10 families; web tests 436 passed.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch B (phases 2-4, T007-T011) landed in ff0aff8: no stock Badge left in routes; pnpm check green.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch C (phase 5, T012-T016) landed in 1f855d4: gallery sample row outside the counted #states selector; e2e count 35; README and spec 002 amendment note; pnpm check green.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Orchestrator e2e (2026-12-09, after merging origin/main): 9/10 passed in light and in dark; quickstart.spec.ts:209 still expected the stock badge text Revoked. Carded as T019 and dispatched; landed in 847e620 (asserts data-state=revoked on the Agent key pill).
<!-- SECTION:NOTES:END -->
