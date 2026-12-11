---
id: TASK-62
title: Proxy routes and DNS records from the repo, with diff preview
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T19:52:58Z'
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
**Outcome.** Routing and DNS are versioned in git and pushed through the gate with a diff preview, instead of edited by hand on hosts.

**Scope (from the design research feature map):**
- Reverse-proxy routes served from the repo (D4).
- DNS records synced from the repo (D5).

**Builds on:** the runner (TASK-59) and the write gate.

**New ports or adapters:** a reverse-proxy adapter and a DNS adapter.

**Open questions for the spec:**
- Push model (render files) or pull model (proxy's HTTP provider).

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives as routes and DNS records on the proxy and DNS service pages, with the diff preview on the plan page (docs/design/product/SPEC.md section 14.3). Uses the Diff view from TASK-101 (docs/design/design-system/additions-proposal.md section 4.4).
<!-- SECTION:NOTES:END -->
