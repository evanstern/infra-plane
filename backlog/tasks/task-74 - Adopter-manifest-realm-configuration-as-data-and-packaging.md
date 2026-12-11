---
id: TASK-74
title: 'Adopter manifest: realm configuration as data, and packaging'
status: To Do
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T02:43:00Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-6
dependencies: []
ordinal: 73000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Another homelab adopts infra-plane by writing a manifest of hosts, conventions and document locations, with no code change.

**Scope (from the design research feature map):**
- Realm config as data (J4).
- Packaging: one Compose file, documented for adopters (J7).

**Builds on:** ADR-0002 (no site data in the repo), the production Compose file (ADR-0014, ADR-0016).

**Open questions for the spec:**
- Manifest format and validation (zod in packages/contracts, ADR-0021).

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->
