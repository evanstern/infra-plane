---
id: TASK-38
title: 'Scheduler: infra-plane-owned recurring schedules'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:41:00Z'
updated_date: '2026-12-12T00:36:07Z'
labels:
  - placeholder
  - roadmap
  - foundation
milestone: Agents and automation
dependencies: []
ordinal: 37000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Recurring work (drift checks, digests, drills, expiry checks) runs from schedules infra-plane owns, records and audits. Runtime cron is never used for it (ADR-0008).

**Scope (from the design research feature map):**
- Scheduled jobs and scheduled agents (AG5).

**Builds on:** ADR-0008 (scheduling belongs to infra-plane), the record store, the audit log.

**Open questions for the spec:**
- Job model: in-process timer or a durable queue in the record store.
- Whether this lands inside the first slice that needs it (ADR-0004) rather than alone.

**Readiness:** buildable on APIs that exist today.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Schedules and runs are durable records; one in-process ticker claims due slots by compare-and-set, so no slot runs twice
- [x] #2 A job kind is read or record only; a change never runs from a schedule
- [x] #3 Missed runs catch up once, overlapping slots are skipped, timeouts and restarts close runs as failed
- [x] #4 A failed run raises a schedule.failed inbox item and every run shows on the Timeline
- [x] #5 The operator creates, edits, pauses, resumes, runs now and deletes schedules on /agents; writes are audited and operator-only
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/047-scheduler (D1-D11). Phase 1 T001-T004 core scheduler; phase 2 T005-T006 registry, inbox, timeline, API, wiring; phase 3 T007-T011 web, e2e, screenshots, check. One sonnet-implementer per phase.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives on the Agents page as the Schedules section; a schedule is a row, not a page (docs/design/product/SPEC.md sections 4, 10, 14.4). No new state family proposed; if schedules need states, propose them in this card's spec against docs/design/design-system/additions-proposal.md section 1.1.

Phase 1 (T001-T004) done: aae5a60..a67fe75. Calls: Intl only; delete is a tombstone (no store delete); resume recomputes from now; run now works while paused; thrown job errors recorded without text (job-error). Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Phase 2 (T005-T006) done: 70a3ea2, bb95cd4. Open from phase 2, folded into phase 3: schedule writes not yet mapped by the audit Timeline source; run now blocks until the run ends. Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Phase 3 (T006a gaps, T007-T011) done: 6bbc6b8..b2fa60e. Schedule writes reach the Timeline as schedule.change; run now returns the started run. Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Main merge (TASK-45, 94, 95): acc73e8. /agents keeps the base assist set (no profile; ADR-0025 fallback). Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
pnpm check after merge: 102/103 (store-postgres no-Docker baseline).

Main merge (TASK-66): a8784a7. Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Main merge (TASK-46): 3289105. Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Main merge (TASK-54): d2cab7a; one Agents page, Runs then Schedules. Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Scheduler (spec 047). Schedules and runs are durable records; one in-process ticker every 30 s claims due slots by compare-and-set; cadences every N (5 min floor), daily, weekly in IP_TIMEZONE. Job registry allows read or record kinds only; first kind sources.check. Missed runs catch up once, overlaps skip, timeouts and restarts close runs as failed. schedule.failed inbox kind, schedule-runs and schedule.change Timeline events. Operations: schedule_list and schedule_runs for agents; six operator-only writes with previews (pause/resume inverses). API /api/schedules; /agents Schedules section (Agents link now available). pnpm check 102/103 (store-postgres no-Docker baseline); e2e/schedules.spec.ts proven in CI.
<!-- SECTION:FINAL_SUMMARY:END -->
