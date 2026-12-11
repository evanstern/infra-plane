---
id: TASK-66
title: Unified health view and healthcheck-of-healthchecks
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-11T23:41:40Z'
labels:
  - roadmap
  - slice
milestone: m-5
dependencies:
  - TASK-45
ordinal: 65000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** One view joins uptime checks, host and container metrics, and container health; checks that never fail, never run or are misconfigured are flagged; disk pressure and uncapped logs are guarded.

**Scope (spec 045, specs/045-unified-health):** runtime-neutral check-source and metrics-source ports (ADR-0027) with Gatus and Beszel adapters and fakes; a core health service with state rules (up, down, flapping, silent), findings and placement rules; read operations and HTTP routes; live Q&A source; Health report at /estate/reports/health and the Health tab (TASK-97 frame); Inbox kinds check.down and check.silent (TASK-98 registry).

**Settled open question:** first monitors are Gatus and Beszel, because the reference deployment runs both (research R1). Others are later adapters.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Phase 1: ADR-0027, contracts, ports and contract suites, logCap on the runtime port
- [x] #2 Phase 2: fake, Gatus and Beszel adapters pass their suites against fixture servers
- [x] #3 Phase 3: placement, rules, health service, operations, live Q&A source
- [x] #4 Phase 4: config, wiring and HTTP routes
- [x] #5 Phase 5: Health report and Health tab (after TASK-97)
- [x] #6 Phase 6: Inbox kinds (after TASK-98), e2e and docs; CI check, e2e, gitleaks and deny-list green
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec set at specs/045-unified-health (orchestrator-authored). One sonnet-implementer per phase; built on a local branch stacked on TASK-45. Phase 5 waits for TASK-97, phase 6 for TASK-98.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives in the matrix's Monitored column, the Health report, the Health tab of every entity, and as the inbox item kinds 'check down' (Cannot wait) and 'check silent' (This week) (docs/design/product/SPEC.md sections 6.2, 7.1, 7.3). Uses the Check family, which TASK-98 adds first for 'Sources reporting'; 'down' on the danger hue needs the rule change in TASK-101 (docs/design/design-system/additions-proposal.md sections 1.2, 1.6).

Spec: specs/045-unified-health

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(phases 1-2 grouped, the ports with their adapters; served= from the implementer's report. Orchestrator verified field names against upstream source: Beszel systems info cpu/mp/dp and container stats n/c/m match. Gatus: fields match, but page/pageSize on /api/v1/endpoints/statuses pages each endpoint's RESULTS, not endpoints, and Gatus protects its API with basic auth or OIDC, not bearer; both fixed in the next dispatch. No second Beszel containers code path for now; Gatus kind from condition shape is enough.)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(phase 3, T008-T012, plus the Gatus correction; served= from the implementer's report. Deviations D10-D17. Orchestrator: keep the check port as is (D12, never-fails stays conservative); host:<name> accepted for a runtime host with no VM; swap to TASK-69's entity-key parser when both are on main.)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
(phase 4, T013-T014; served= from the implementer's report. Deviations D18-D22; D19's strict file rules accepted. A health control port, if e2e needs one, is phase 6's call.)

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Merge of TASK-45 branch (5fa3b5c) and phases 5-6 (61956b2, f8a6792). AC 6 e2e proof rides CI on the PR. Rulings: control port stays unwired (D22, quickstart 3 walks the demo's silent check); screenshots deferred (D26).

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5
CI e2e locator fix (82e890d): health.spec.ts strict-mode matches; VM 9001's Health tab legitimately shows two hosts' metrics (demo-web and the runtime host placed on it).

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5
e2e fix (7747112): Findings assertion matches the Disk pressure finding.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Unified health (spec 045, ADR-0027): runtime-neutral check-source and metrics-source ports with fake, Gatus and Beszel adapters; core health service with state rules (up, down, flapping, silent), findings and placement; get_health_report and get_entity_health operations; /api/health routes; Health report at /estate/reports/health and a Health tab on nodes, VMs and stacks; Inbox kinds check.down and check.silent; e2e/health.spec.ts; docs/health-sources.md. Deviations D1-D32 in specs/045-unified-health/deviations.md. Deferred: control port for silencing a demo check (D22), 1440/390 screenshots (D26).
<!-- SECTION:FINAL_SUMMARY:END -->
