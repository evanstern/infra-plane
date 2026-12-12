---
id: TASK-68
title: Alert intake, dedupe and routing, plus silent-failure detectors
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T02:08:43Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-5
dependencies:
  - TASK-66
ordinal: 67000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Alerts arrive in one place, are deduplicated and routed to a notifier with actionable buttons. Services that are up but doing nothing are caught.

**Scope (from the design research feature map):**
- Alert routing and dedupe in front of a push notifier (E8).
- Silent-failure detectors (E7).

**Builds on:** the health view (TASK-66), the write gate for alert actions.

**New ports or adapters:** an alert-intake endpoint and a notifier port (for example Gotify or ntfy).

**Open questions for the spec:**
- Detector rules per service: declared, or learned.

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Alerts post to an authenticated intake endpoint (generic and Alertmanager formats) and are stored as infra-plane records
- [x] #2 Repeats dedupe by fingerprint; alerts on one entity within the group window are one group and one Inbox item; down checks fold into the group
- [x] #3 Routes send group openings, severity rises, repeats and resolutions to configured notifiers (several instances) with retry; the first real notifier adapter is the operator's pick, plus a fake
- [x] #4 Declared silent-failure detectors (heartbeat, activity, freshness) appear as checks in the Health report and reach the Inbox and notifier
- [x] #5 Settings shows Notifications; Timeline has alert.fired, alert.resolved, notification.sent; read operations list alert groups and detectors
- [x] #6 Open questions Q-A and Q-B answered by the operator
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 059 (specs/059-alerts-and-detectors). Phases: 1 ADR-0030 (renumbered from 0029; lane A's TASK-42 holds 0029), contracts, ports; 2 intake formats + notifiers; 3 core alerts; 4 detectors, operations, timeline, Q&A; 5 server/API; 6 web, inbox, e2e, docs. Dispatch sonnet-implementer per phase (1+2, 3+4, 5+6 grouped: recorded call, small adjacent phases). Q-A (notifier) and Q-B (detector rules) asked by decision card 2026-12-11.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Feeds the Inbox: alerts become items after dedupe, and alerts of one incident are one item. Alerts are rows on the Timeline; notification routing is in Settings (docs/design/product/SPEC.md sections 6.2, 9, 12). No new family here; the Incident family is TASK-70's.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(phases 1+2, T001-T006; served= from the implementer's report, transcript not readable on this host)

Operator answers 2026-12-12: Q-A notifier = Gotify (first real adapter; built in notifier-gotify). Q-B = declared now, learned later; follow-up card created for learned baselines.
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(phases 3+4, T007-T014; served= from the implementer's report)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(phases 5+6, T015-T020; served= from the implementer's report)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(main merge after TASK-46 and TASK-38, ADR renumber; served= from the implementer's report)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(CI fix: e2e warning alert, distinguishing alert timeline summaries; main merge with TASK-42; served= from the implementer's report)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(main merge after TASK-56; served= from the implementer's report)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(main merge after TASK-40; served= from the implementer's report)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(main merge after PR 62; served= from the implementer's report)
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Alert intake (generic and Alertmanager formats, bearer token per sender, size and rate limits), dedupe by fingerprint and per-entity groups that fold down checks in, routing to several notifier instances with retry (Gotify, the operator's pick, plus a fake), and declared silent-failure detectors (heartbeat, activity, freshness) that appear as checks in the Health report. Adds the alert.group Inbox kind, three Timeline kinds, a Settings Notifications section with Send a test, three read operations, a live Q&A source, ADR-0030, docs/alerts.md and e2e. Deviations D1-D18 in specs/059-alerts-and-detectors/deviations.md. Follow-up: TASK-103 (learned baselines). Nothing touches production; pointing the real uptime monitor and Gotify at infra-plane is a deployment change that needs the operator's go-ahead.
<!-- SECTION:FINAL_SUMMARY:END -->
