# Implementation Plan: Desired vs actual

**Branch**: `claude/project-thread-ke5s57` | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md)

## Summary

A runtime-neutral `desired-state` port with config-selected adapters (`iac-dir` through a layout
manifest, `catalog`, `fake`); the runtime workload gains `unit`; a core drift service joining
sources and runtime; `get_drift`, `/api/drift`, the `drift.detected` Inbox kind; the Drift report,
the stack's declared-vs-running section, and fact disagreements on the service Docs tab; docs per
adapter for AI setup flows. Decisions: [research.md](research.md).

## Technical Context

TypeScript on Node. One new dependency: `yaml` in the `iac-dir` adapter only (R2). No stored
records. Tests: vitest, a desired-state contract suite, fixture directories; e2e in CI.

## Constitution Check

- [x] I. No site data: fixtures and demo use placeholders; the operator's repo path is config.
- [x] II. Ports and adapters: new port, three adapters, contract suite.
- [x] III. Gate writes: read only.
- [x] IV. Cite or abstain: findings name their source and file.
- [x] V. Vertical slice.

## Project Structure

```text
packages/contracts/src/drift.ts, runtime.ts (unit)
packages/core/src/ports/desired-state.ts, app/drift.ts, app/operations/drift.ts, app/inbox/kinds/drift-detected.ts
packages/core/test/contract/desired-state.contract.ts
packages/desired-fake/  packages/desired-iac-dir/
apps/server/src/drift-wiring.ts, config.ts
apps/api/src/api/drift.ts
apps/web/app/routes/estate.reports.drift.tsx (+ stack Changes, service Docs sections)
e2e/drift.spec.ts  docs/desired-state.md
```

## Phases

1. Contracts and port. 2. Adapters. 3. Core, server, API. 4. Web. 5. E2E and docs.
