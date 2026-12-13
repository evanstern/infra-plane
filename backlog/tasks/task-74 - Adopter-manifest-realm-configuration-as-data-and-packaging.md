---
id: TASK-74
title: 'Adopter manifest: realm configuration as data, and packaging'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-13T06:42:36Z'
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

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec specs/125-adopter-manifest (ADR-0115): IP_REALM_FILE manifest as a baseline layer under env (settings + one section per non-secret config file), secrets never in it, YAML with published JSON Schema, realm init/check/show CLI, Settings > Realm read-only view, adopter Compose + docs/adopting.md. Three decision cards posted; built on recommendations.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives in Settings as a read-only view of the realm manifest (docs/design/product/SPEC.md sections 12, 14.6). The manifest must be able to declare several storage adapters and instances (operator, decision 3; see TASK-43). No design-system additions.

Operator answers 2026-12-13: manifest replaces the files; YAML (JSON accepted); Compose file plus realm CLI. T001-T004 built on the recommendation, T005 moved D1 to the answer (clash fails naming both, one deprecation warning, realm migrate, ADR-0115 Accepted).
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Implementer calls: IP_CATALOG_FILE and IP_PVE_CA_FILE stay variables; JSON Schema field-checks backupSkip/authz only, loaders validate the rest; compose service stays app; new source value env for non-deprecated variables; .env.example keeps compose-level paths.

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5
CI fix: scripts/check-compose.sh asserted the spec-008 compose contract (IP_HYPERVISOR default); rewritten to spec 125 D6 (manifest mount, secrets only, no non-secret IP_* passthrough).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Adopter manifest (spec 125, ADR-0115): IP_REALM_FILE YAML/JSON manifest with settings and one section per non-secret config file replaces the variables and files; old non-secret vars are a deprecated fallback (clash fails start-up, one warning otherwise); secrets never in it; realm init/check/show/migrate CLI; Settings > Realm read-only view; adopter compose file and docs/adopting.md.
<!-- SECTION:FINAL_SUMMARY:END -->
