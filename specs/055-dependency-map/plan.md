# Implementation Plan: Dependency map and blast radius

**Branch**: `claude/project-thread-ke5s57` | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md)

## Summary

A core dependency service composing discovered edges (hypervisor, workload runtime) and declared
ones (service catalog `dependsOn`); blast radius computed at plan time and stored on the plan;
read operations and HTTP routes; the Dependencies tab, the blast radius list on the plan page and
plan block, the declare rows on the service edit form, and `/estate/map`. Decisions:
[research.md](research.md).

## Technical Context

TypeScript on Node; no new dependencies. No new stored record type (the plan record gains an
optional field; the catalog entry gains an optional field). Tests: vitest (core graph and radius
on fixture graphs, catalog contract round trip, API routes), web component tests, e2e in CI.

## Constitution Check

- [x] I. No site data: fixtures use the demo estate and placeholders.
- [x] II. Ports and adapters: no new port; sources read existing ports; catalog adapters gain a
      field under the contract suite.
- [x] III. Gate writes: no new infrastructure write; catalog edits stay operator-only record writes.
- [x] IV. Cite or abstain: `get_blast_radius` reports missing sources instead of claiming
      completeness.
- [x] V. Vertical slice: core, API, operations, web, e2e, docs.

## Project Structure

```text
packages/contracts/src/dependencies.ts     # relation, edge, blast radius, map schemas
packages/contracts/src/catalog.ts          # dependsOn
packages/contracts/src/plans.ts            # optional blastRadius on plan detail
packages/core/src/app/dependencies/        # graph.ts, sources.ts, blast-radius.ts, sentences.ts
packages/core/src/app/operations/dependencies.ts
packages/catalog-file, packages/catalog-akashic  # dependsOn round trip
apps/server/src/...                        # wiring (no config: on when the hypervisor is)
apps/api/src/api/dependencies.ts
apps/web/app/routes/estate.map.tsx, estate.stacks.$stack.dependencies.tsx,
  estate.services.$service.dependencies.tsx
packages/ui/src/components/ds/blast-radius-list.tsx
e2e/dependencies.spec.ts
```

## Phases

1. Contracts (dependencies, catalog `dependsOn`, plan `blastRadius`); catalog contract suite case.
2. Core: sources, graph, blast radius, sentences; `plan_change` stores the radius; operations.
3. Catalog adapters round-trip `dependsOn`; server wiring; API routes.
4. Web: blast radius list (plan page, plan block); Dependencies tab; edit-form rows.
5. Web: `/estate/map`, views handle, `estate.map` assist profile.
6. E2E and docs.
