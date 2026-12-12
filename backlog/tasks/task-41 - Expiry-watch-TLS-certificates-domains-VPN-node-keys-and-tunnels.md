---
id: TASK-41
title: 'Expiry watch: TLS certificates, domains, VPN node keys and tunnels'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T07:02:11Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-0
dependencies:
  - TASK-38
  - TASK-68
ordinal: 40000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Nothing expires by surprise. The operator sees what expires next and is notified ahead of time.

**Scope (from the design research feature map):**
- TLS certificate and domain expiry watch (H5).
- VPN node and key expiry, tunnel health (H6).

**Builds on:** the scheduler (TASK-38) and alert routing (TASK-68).

**New ports or adapters:** probes for certificates and domains; a VPN provider adapter.

**Open questions for the spec:**
- Notice windows and who is told.
- Which write action belongs here, for example renewing a certificate.

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The Expiry report lists certificates, domains and VPN keys soonest first, with source, entity and days left
- [x] #2 Items enter the Inbox at noticeDays (When you can), soonDays (This week) and expiry (Cannot wait); tunnels down raise tunnel.down
- [x] #3 One push per item per threshold through alert routes; renewal clears it
- [x] #4 Sources tls, rdap, tailscale and fake are configured by IP_EXPIRY_FILE with docs per adapter; windows are also editable in Settings, audited
- [x] #5 No secret value or key material appears in any response, record, log or audit entry
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 065 (specs/065-expiry-watch), ADR-0044: ExpirySourcePort with tls, rdap, tailscale (read only) and fake adapters, several instances; expiry.collect job storing readings; Expiry and Check states; windows per kind from file, overridable in Settings; Inbox kinds expiry.upcoming/expiring/expired and tunnel.down; expiry detector kind pushes at 7 days and at expiry; Expiry report, Health tab section, matrix column; list_expiry tool. Two phases dispatched to sonnet.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives in the matrix's Expiry column, the Expiry report, the Health tab of the entity, and as the inbox item kinds 'expiring' (This week) and 'expired' (Cannot wait) (docs/design/product/SPEC.md sections 6.2, 7.1, 7.3). Carries the Expiry family; 'expired' on the danger hue needs the rule change in TASK-101 (docs/design/design-system/additions-proposal.md sections 1.2, 1.6). Possible wrong dependency, not changed: an expiry item in the Inbox does not need alert routing (TASK-68); only push notification does.

Operator answer 2026-12-12 05:24Z (decision card): first VPN source is the Tailscale API, read only (node key expiry, last seen); Headscale and WireGuard later as more adapters behind the same port.

Operator answer 2026-12-12 05:24Z (decision card): warn only; certificate renewal becomes a later card (renew by approved plan).

Operator answer 2026-12-12 05:24Z (decision card): Inbox item from 30 days out (This week from 7), push through alert routes at 7 days and at expiry; windows configurable per kind.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 1 judgment calls: second record type expiry-windows; error codes expiry.conflict/invalid/not_configured; detectors generated per item and threshold (unplaced) so each threshold pushes; discover refused as not available yet; tunnel never seen = Check silent; item ids <source>:<kind>:<subject>.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 2: report, Health section, matrix Expiry column (links to the report), Settings windows (hidden when not configured; a read-only flag needs a contract change), Expiry state pills (gallery 92 before main merge). e2e found two phase-1 bugs (duplicate rows after a failed read; fake 'now' parse), fixed. Fix pass: generated expiry detectors no longer appear as check.* or alert.group Inbox items; the demo routes unplaced detector alerts to a second fake notifier demo-expiry-push so alerts e2e counts stay exact. Known: Timeline and the Health report still list the generated expiry detectors as checks. Local: check 264/264, e2e 174/174.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Expiry watch (spec 065, ADR-0044): an ExpirySourcePort with tls, rdap, tailscale (read only) and fake adapters, several instances by IP_EXPIRY_FILE, docs per adapter; expiry.collect job storing readings; Expiry and Check states; windows per kind from file, overridable in Settings (audited, operator-only); Inbox kinds expiry.upcoming/expiring/expired and tunnel.down; expiry detector kind pushes at soonDays and at expiry through alert routes; Expiry report, Health tab section, matrix column; list_expiry tool. Warn only; renewal is TASK-128.
<!-- SECTION:FINAL_SUMMARY:END -->
