---
id: TASK-68
title: Alert intake, dedupe and routing, plus silent-failure detectors
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T23:58:38Z'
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

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Feeds the Inbox: alerts become items after dedupe, and alerts of one incident are one item. Alerts are rows on the Timeline; notification routing is in Settings (docs/design/product/SPEC.md sections 6.2, 9, 12). No new family here; the Incident family is TASK-70's.
<!-- SECTION:NOTES:END -->
