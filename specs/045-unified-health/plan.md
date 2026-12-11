# Implementation Plan: Unified health

**Branch**: `claude/project-thread-ke5s57` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

## Summary

Two runtime-neutral read ports (check source, metrics source; ADR-0027) with Gatus and Beszel
adapters and fakes; a core health service joining them with the workload runtime's container
health; state and finding rules from research R5–R6; placement rules (R7); HTTP and registry read
operations; a live Q&A source; the Health report and Health tab; Inbox kinds for down and silent
checks. Decisions: [research.md](research.md).

## Technical Context

**Language/Version**: TypeScript on Node. **Dependencies**: none new. **Storage**: none (all state
read in place, ADR-0007). **Testing**: vitest, port contract suites, fixture servers; e2e in CI.
**Project Type**: Turborepo monorepo. **Performance**: report with 100 checks within 2 s.
**Constraints**: read-only adapters; no site data; credentials from env only; never contact a real
monitor in tests. **Scale**: up to 500 checks, 50 hosts.

## Constitution Check

- [x] I. No site data: sources and placement in a deployment file; fixtures use placeholders.
- [x] II. Ports and adapters: two new ports with contract suites and fakes; ADR-0027.
- [x] III. Gate writes: none; read-only.
- [x] IV. Cite or abstain: health is a live context source with read time.
- [x] V. Vertical slice: ports, adapters, core, API, operations, Q&A, web, inbox, e2e.

## Project Structure

```text
docs/adr/0027-health-source-ports.md
packages/contracts/src/health.ts
packages/core/src/ports/{check-source,metrics-source}.ts
packages/core/src/ports/workload-runtime.ts      # + optional logCap on Workload
packages/core/src/app/health.ts, health-rules.ts, health-placement.ts
packages/core/src/app/operations/health.ts
packages/core/test/contract/{check-source,metrics-source}.contract.ts
packages/health-fake/        packages/health-gatus/     packages/metrics-beszel/
packages/runtime-docker, runtime-fake               # logCap
packages/source-health/
apps/server/src/health-wiring.ts, config.ts         # IP_HEALTH_SOURCES_FILE, IP_HEALTH=fake
apps/api/src/api/health.ts
apps/web/...  (report route, Health tab, inbox kinds)
e2e/health.spec.ts
```

## Phases

1. ADR-0027, contracts, port types, contract suites; `logCap` on the runtime port and both runtime
   adapters.
2. Adapters: fake (check + metrics, with control), Gatus, Beszel against fixture servers.
3. Core: placement, rules, health service, operations, source-health.
4. Server and API: config, wiring, routes; demo config.
5. Web (after TASK-97; Check family per R8): Health report `/estate/reports/health`, Health tab.
6. Inbox kinds (after TASK-98), e2e, docs.
