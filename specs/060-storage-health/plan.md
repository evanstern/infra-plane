# Implementation Plan: Storage health

**Branch**: `claude/project-thread-7hqide` | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md)

## Summary

A multi-instance Storage port and a Mount-probe port (ADR-0032), with fake, Synology (read-only)
and SSH adapters; a storage service that keeps last-good state per instance, records capacity
samples, forecasts fill dates, and serves as the `storage` check source; a gated remount action;
the `share:` entity with a Share page, estate-tree group and Storage report; a Capacity state
family; a `storage.will-fill` Inbox kind; reads, operations and a Q&A source. Decisions:
[research.md](research.md).

## Technical Context

**Language/Version**: TypeScript on Node. **Dependencies**: none new in npm (the SSH adapter uses
the system client). **Storage**: record store (new type `capacity-sample`). **Testing**: vitest,
contract suites, fixture servers, injected spawn; e2e in CI. **Performance**: report of 200
subjects within 2 s. **Constraints**: no NAS writes; remount only through the gate; no site
data; credentials from env only; never contact a real NAS or host in tests. **Scale**: 5
instances, 200 shares, 100 client mounts.

## Constitution Check

- [x] I. No site data: instances, probes and mounts in a deployment file; placeholders.
- [x] II. Ports and adapters: two ports, contract suites, fakes, several instances (decision 3).
- [x] III. Gate writes: remount is a plan with preview, approval and audit.
- [x] IV. Cite or abstain: storage is a live context source with read times.
- [x] V. Vertical slice: ports, adapters, core, gate, API, operations, Q&A, web, inbox, e2e.

## Project Structure

```text
docs/adr/0032-storage-and-mount-probe-ports.md
docs/storage.md
packages/contracts/src/storage.ts, timeline.ts (+ storage.remount), health.ts (+ share, volume), entity keys (+ share:)
packages/core/src/ports/{storage,mount-probe}.ts
packages/core/src/app/storage/{service,forecast,checks,samples}.ts
packages/core/src/app/gate-storage.ts
packages/core/src/app/operations/storage.ts
packages/core/src/app/inbox/kinds/storage-will-fill.ts
packages/core/test/contract/{storage,mount-probe}.contract.ts
packages/storage-fake/  packages/storage-synology/  packages/mount-fake/  packages/mount-ssh/
packages/source-storage/
packages/ui/src/lib/states.ts (Capacity family)
apps/server/src/storage-wiring.ts, config.ts, record-types.ts
apps/api/src/api/storage.ts
apps/web/... (shares in the estate tree, Share page and tabs, Storage report, VM disk forecast on the VM Overview, Settings section, inbox evidence chart)
e2e/storage.spec.ts
```

## Phases

1. ADR-0032, contracts (wire, config, entity key, check kinds, timeline kind, codes), ports,
   contract suites, record type, Capacity family.
2. Adapters: storage-fake, mount-fake, storage-synology (fixture server), mount-ssh (injected spawn).
3. Core: forecast, samples, checks, storage service, gate family `storage.remount`, operations,
   Inbox kind, source-storage.
4. Server and API: config, wiring, routes, demo.
5. Web: tree group, Share page and tabs, Storage report, VM disk forecast, Settings, evidence
   chart; e2e; docs.
