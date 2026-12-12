---
id: TASK-62
title: Proxy routes and DNS records from the repo, with diff preview
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T05:48:07Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-4
dependencies:
  - TASK-59
ordinal: 61000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Proxy routes and DNS records from the repo, with a diff preview (spec specs/074-routes-and-dns). A network-declarations file in the repo declares routes and records. New ports proxy-routes (traefik-file adapter: renders Traefik dynamic-config files into a managed directory, local or ssh transport; fake) and dns-records (pihole v6 API adapter; fake). A network gate family (route.sync, dns.sync) previews the diff, is fingerprinted on live state and only the operator applies. Routes and DNS records tabs on the mapped service pages. Operator answer 2026-12-12: Traefik files + Pi-hole.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Phase 1: contracts, ports and contract suites, declarations reader
- [ ] #2 Phase 2: fakes, traefik-file (local and ssh), pihole adapters
- [ ] #3 Phase 3: network service, gate family, records, Inbox kind, job, operations, redaction
- [ ] #4 Phase 4: config IP_NETWORK_FILE/IP_NETWORK, wiring, routes, demo
- [ ] #5 Phase 5: Routes and DNS tabs, Plan sync, diff previews
- [ ] #6 Phase 6: e2e and docs per adapter; CI check, e2e, gitleaks and deny-list green
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 074 phases 1-6, dispatched to sonnet implementers.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives as routes and DNS records on the proxy and DNS service pages, with the diff preview on the plan page (docs/design/product/SPEC.md section 14.3). Uses the Diff view from TASK-101 (docs/design/design-system/additions-proposal.md section 4.4).
<!-- SECTION:NOTES:END -->
