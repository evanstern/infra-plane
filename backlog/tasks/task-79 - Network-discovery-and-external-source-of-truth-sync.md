---
id: TASK-79
title: Network discovery and external source-of-truth sync
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-13T09:24:55Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-1
dependencies:
  - TASK-45
ordinal: 78000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Unknown devices and services on the LAN are found and can be adopted or ignored. Adopters who already keep a source of truth can sync with it.

**Scope (from the design research feature map):**
- Auto-discovery of unknown devices and services (B5).
- Optional NetBox or Nautobot sync (B8).

**Builds on:** inventory (TASK-45).

**New ports or adapters:** a discovery adapter and a source-of-truth adapter.

**Open questions for the spec:**
- Scanning consent and scope.

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Passive discovery (Pi-hole DHCP leases, hypervisor guest NICs, runtime) finds devices no known entity accounts for; each is an Inbox item Unknown device found
- [x] #2 Adopt (plan) writes a catalog entry and makes a device entity; Ignore (plan) hides it until its fingerprint changes
- [x] #3 Active scans run only on allow-listed subnets, each run an operator-approved network.scan plan
- [x] #4 A read-only source-of-truth port with NetBox and fake adapters makes imported devices known
- [x] #5 Settings, the Unadopted tree group, list_discovered_devices and docs/discovery.md + docs/source-of-truth.md ship; e2e walks adopt and ignore on the demo
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives in the estate tree as an 'unadopted' group, as the inbox item kind 'unknown device' under When you can, and in Settings for source-of-truth sync (docs/design/product/SPEC.md sections 5.5, 6.2, 14.6). Needs an adoption state this design does not define; propose it in this card's spec (docs/design/design-system/additions-proposal.md section 5).

Lane C wave 5. Spec 129 (specs/129-network-discovery), ADR-0120. Built on the recommended answers of the three W5-OC-1 cards posted 2026-12-13 ~06:05Z; ADR stays Proposed until Evan answers.

2026-12-13 06:09Z Evan picked 'Passive first, scans opt-in by plan' (card 1, = rec).

2026-12-13 06:09Z Evan picked 'Adopt into catalog, ignore sticks' (card 2, = rec).

2026-12-13 06:10Z Evan picked 'Port, NetBox read-only first' (card 3, = rec). ADR-0120 Accepted.

Implementer (sonnet tier, claude-sonnet-5-5): spec 129 built on task-79-local. AC 5 left unticked: the e2e walk (e2e/network-discovery.spec.ts) is written but needs the demo stack and was not run here. Deviations: specs/129-network-discovery/deviations.md.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

e2e network-discovery.spec.ts green in CI on 43f35d7e (PR 136).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Discovery port (Pi-hole DHCP leases, hypervisor guest NICs, runtime, nmap scans by plan on allow-listed subnets, fake) finds unknown devices as Inbox items; adopt (catalog entry, device entity) and ignore (until fingerprint changes) are plans; read-only source-of-truth port with NetBox and fake. Settings, Unadopted tree group, device pages, list_discovered_devices, docs/discovery.md and docs/source-of-truth.md. Spec 129, ADR-0120. No live scan run (needs Evan's go-ahead).
<!-- SECTION:FINAL_SUMMARY:END -->
