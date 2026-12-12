---
id: TASK-46
title: Service pages and the coverage matrix
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T23:58:07Z'
labels:
  - roadmap
  - slice
milestone: m-1
dependencies:
  - TASK-39
  - TASK-45
  - TASK-66
  - TASK-97
ordinal: 45000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Every service has a page (purpose, placement, backup row, checks, documents, changes, logs) and a matrix shows every service against monitored, backed up, restore-tested, documented, image-pinned and log-capped.

**Scope (spec 046, specs/046-entity-pages-coverage):** a service catalog port (ADR-0028) with an Akashic adapter (read and write) and a file adapter; coverage service; read and record operations and HTTP routes; coverage matrix at /estate with the narrow gaps list; Service page, tree level, edit form; 'Explain this' as an assistant suggestion.

**Operator decision (2026-12-11, Q6):** option A, a service catalog port; 'For my purposes the port's adapter can simply write and read to/from Akashic.'
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Phase 1: ADR-0028, contracts, port and contract suite
- [x] #2 Phase 2: file and Akashic catalog adapters pass the suite (Akashic against a fake MCP server)
- [x] #3 Phase 3: catalog and coverage services, operations
- [x] #4 Phase 4: config, wiring and routes
- [x] #5 Phase 5: Coverage family, matrix and gaps list, Service page, edit form, Explain
- [x] #6 Phase 6: e2e and docs; CI check, e2e, gitleaks and deny-list green
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec set at specs/046-entity-pages-coverage (orchestrator-authored). One sonnet-implementer per phase; built on a local branch stacked on TASK-66.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives at /estate as the coverage matrix (eight columns, a narrow gaps list), and as the Service page with its tabs; 'Explain this' is a suggestion in the assistant panel, not a panel of its own (docs/design/product/SPEC.md sections 7.1, 7.2). Carries the Coverage family and the coverage cell (docs/design/design-system/additions-proposal.md sections 1.2, 4.5). Dependency added: TASK-97, because the matrix and entity pages sit in the shell's entity frame and estate tree.

Spec: specs/046-entity-pages-coverage
Q6 answered 2026-12-11 by the operator on a decision card in the lane C thread: option A (service catalog port), with the Akashic adapter reading and writing.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(phases 1-2 grouped, T001-T005; served= from the implementer's report. Deviations D1-D10. Orchestrator: JSON-in-YAML accepted (no new dependency); put must preserve operator text outside the fenced block (phase 3).)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(phase 3, T006-T008 plus the D8 ruling; served= from the implementer's report. Deviations D11-D16. Orchestrator: phase 4 wires catalog and coverage into OperationServices with a catalog-bearing golden; docResolves checks akashic:<id> refs through the Akashic client when configured; catalogListSchema gains optional readAt and unreachable; the chat tool set offering update_service is the assistant lane's concern.)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Phase 4 (T009, T010) done in 101f35e, 13a834e. Rulings: accept D19 (backup columns always shown, since the backup service always exists via the hypervisor source); PUT /api/services/:name keeps 200 for create and update (contract names no status). Slip noted: T009/T010 tests not run red first.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Merges of task-66-local and TASK-45 branch, phases 5-6 (5524c74..fa745cb). Rulings: command bar service search and an update_service preview are follow-up cards, not this PR; D29 stands (per-reference resolution not on the wire).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Entity pages and the coverage matrix (spec 046, ADR-0028): a runtime-neutral service-catalog port with file (JSON) and Akashic adapters (the Akashic adapter reads and writes, per Evan's Q6); core catalog and coverage services; list_services, get_service and get_coverage operations (update_service operator-only); GET/PUT /api/services with 409 on version conflict and GET /api/coverage; Coverage family pills, the coverage matrix and gaps list on /estate, a Needs you column fed by the Inbox, service pages at /estate/services/:service with Overview, Backups, Health, Changes, Logs and Docs tabs, the tree's service level, an edit form and Add a service, and Explain via the assistant panel; e2e/coverage.spec.ts; docs/service-catalog.md. Deviations D1-D35. Follow-ups: command bar search for services and stacks, an update_service chat preview, per-reference doc resolution on the wire (D29), screenshots.
<!-- SECTION:FINAL_SUMMARY:END -->
