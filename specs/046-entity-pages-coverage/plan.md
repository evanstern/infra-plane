# Implementation Plan: Service pages and the coverage matrix

**Branch**: `claude/project-thread-ke5s57` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

## Summary

A service catalog port (ADR-0028) with an Akashic adapter (read and write, the operator's choice)
and a file adapter; a coverage service joining catalog, runtime, health, backups and inbox; read and
record operations and HTTP routes; the coverage matrix at `/estate`, the Service page and tree
level, the edit form, and "Explain this". Decisions: [research.md](research.md).

## Technical Context

TypeScript on Node; no new dependencies (YAML via the parser the repo already uses, or a minimal
one if none — record it). No new stored records: the catalog lives in the adapter's store. Tests:
vitest, a catalog contract suite, a fake MCP server for Akashic; e2e in CI. Performance: matrix with
60 services within 2 s.

## Constitution Check

- [x] I. No site data: catalog content lives in Akashic or a deployment file; fixtures use
      placeholders.
- [x] II. Ports and adapters: catalog port, two adapters, contract suite; ADR-0028.
- [x] III. Gate writes: catalog edits are record writes (operator only, audited, version-checked);
      no infrastructure change.
- [x] IV. Cite or abstain: catalog facts reach chat through `get_service`; documents through the
      existing Akashic context source.
- [x] V. Vertical slice.

## Project Structure

```text
docs/adr/0028-service-catalog-port.md
packages/contracts/src/catalog.ts, coverage.ts
packages/core/src/ports/service-catalog.ts
packages/core/src/app/catalog.ts, coverage.ts, operations/catalog.ts
packages/core/test/contract/service-catalog.contract.ts
packages/catalog-file/      packages/catalog-akashic/
apps/server/src/catalog-wiring.ts, config.ts   # IP_CATALOG=akashic|file, IP_CATALOG_FILE, IP_CATALOG=fake demo
apps/api/src/api/catalog.ts                    # GET /api/services, /api/services/:name, PUT, GET /api/coverage
apps/web/...                                   # matrix, service page, tree level, edit form, explain
e2e/coverage.spec.ts
```

## Phases

1. ADR-0028, contracts, port, contract suite.
2. Adapters: file (and demo catalog), Akashic (fake MCP server tests).
3. Core: catalog service (cached reads, writes), coverage service (R3), operations.
4. Server and API: config, wiring, routes.
5. Web: Coverage family; matrix and gaps list; Service page with tabs; tree level; edit form;
   Explain.
6. E2E and docs.
