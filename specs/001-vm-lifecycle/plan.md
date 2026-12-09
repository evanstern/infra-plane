# Implementation Plan: VM inventory and lifecycle actions

**Branch**: `task-7-slice-vm-lifecycle` | **Date**: 2026-12-09 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/001-vm-lifecycle/spec.md`

## Summary

Build infra-plane's first vertical slice: a live inventory of QEMU VMs on a Proxmox VE
hypervisor, plus power and snapshot actions behind the write gate. It also builds the shared
foundations:

- A TypeScript monorepo: a core package that holds the ports and the application layer, plus
  adapter packages.
- One Node process. Hono serves the HTTP API, a React Router UI and an MCP endpoint, and all
  three call the same application operations.
- Three ports, each with a contract suite and two adapters (a real one and a fake one):
  hypervisor, record store and identity.
- The write gate. Plans carry an expiry, a drift fingerprint and a claim-once transition.
  Only an operator can approve. Every call writes a hash-chained audit entry.

Research: [research.md](research.md). Design: [data-model.md](data-model.md),
[contracts/](contracts/), [quickstart.md](quickstart.md).

## Technical Context

**Language/Version**: TypeScript 7.0 on Node 26 (Active LTS since 2026-10-28)

**Primary Dependencies**:
- API: Hono 5, `@hono/node-server` 2.
- UI: React Router 8 (framework mode, server-rendered), React 19, Tailwind 4, shadcn/ui.
- MCP: `@modelcontextprotocol/server` 2.5, using the Web-standard Streamable HTTP transport.
- Sign-in: `openid-client` 6.
- Database: Kysely 0.29 over `pg` 8.
- Validation: zod 4.

**Storage**: PostgreSQL 18, through the record-store port's built-in adapter (ADR-0011)

**Testing**:
- Unit and contract suites: Vitest 5.
- PostgreSQL in tests: Testcontainers.
- End to end: Playwright for the quickstart walk.
- Proxmox adapter: recorded HTTP fixtures, plus an opt-in run against a real host.

**Target Platform**: Linux container (OCI image, amd64 and arm64), deployed with Compose (ADR-0014)

**Project Type**: Web service with a server-rendered UI and an MCP endpoint, in one process

**Performance Goals**:
- Inventory visible within 3 s for 5 nodes and 100 VMs (SC-001).
- Outside changes shown within 15 s (SC-002).

**Constraints**:
- One process and one database.
- No write path outside the gate.
- The core imports no vendor SDK.
- No site data in the repository.

**Scale/Scope**: one hypervisor connection, one operator role, up to 100 VMs

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: still passes.*

- [x] **I. No site data:** fixtures use `example.internal`, RFC 5737 addresses and fake VM
      names. The real-host test reads `IP_TEST_PVE_*` from the environment only. The CI data scan
      runs on the PR (SC-008).
- [x] **II. Ports and adapters:** three ports (hypervisor, record store, identity). Each has
      `capabilities()`, a contract suite, and a real and a fake adapter. The boundary check
      fails CI if `packages/core` imports an adapter package or a vendor SDK (`pg`,
      `openid-client`, any Proxmox client).
- [x] **III. Gate writes at the tool:**
  - The surfaces offer `plan_change` and `apply_change` only.
  - Approval is UI-only and recorded with the operator and the time.
  - Plans expire after a time limit, can be applied only once, and are invalidated by a
    fingerprint check.
  - An apply interrupted by a restart is recorded with outcome `unknown`, never retried.
  - Every call is audited with the caller's key, the arguments, the plan id and the outcome.
- [x] **IV. Cite or abstain:** N/A. The slice has no knowledge or answer feature. The inventory
      is live state, not a cited answer.
- [x] **V. Vertical slice:** one task (TASK-7), one spec, one PR. UI, API, MCP tools, writes,
      audit, contract tests, documentation and three ADRs all land in this slice. No read-only
      stub stands in for a write path.

## Project Structure

### Documentation (this feature)

```text
specs/001-vm-lifecycle/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── hypervisor-port.md
│   ├── record-store-port.md
│   ├── identity-port.md
│   └── agent-tools.md
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks (next phase)
```

### Source Code (repository root)

```text
packages/
├── core/                    # ports, domain, application operations; no vendor imports
│   ├── src/ports/           # hypervisor.ts, record-store.ts, identity.ts
│   ├── src/domain/          # plan state machine, fingerprint, audit chain, redaction
│   ├── src/app/             # operations shared by API and MCP (list_vms, plan_change, apply_change, ...)
│   └── test/contract/       # reusable contract suites, run by every adapter package
├── hypervisor-proxmox/      # Proxmox VE adapter (HTTP + API token)
├── hypervisor-fake/         # in-memory hypervisor; demo CLI hooks
├── store-postgres/          # built-in record store: Kysely, migrations
├── store-memory/            # in-memory record store for unit tests
├── identity-oidc/           # openid-client adapter
└── identity-fake/           # fake OIDC issuer (real OIDC, test users)
apps/
├── server/                  # composition root: Hono app, config, /api, /mcp, /auth, SSE, start-up checks
└── web/                     # React Router UI; server-rendered; bridged into Hono (research R7)
deploy/
├── compose.yaml             # example: app + PostgreSQL
└── compose.demo.yaml        # demo: + fake issuer + fake hypervisor
scripts/check-boundaries.mjs # dependency-boundary check
Dockerfile
docs/adr/0012-0014           # stack, sign-in, deployment
```

**Structure Decision**: a pnpm workspace with one core package and one package per adapter.
Package boundaries make Principle II mechanical, because a core file cannot import what its
`package.json` does not declare. `apps/server` is the only place where adapters are wired to
ports.

## Complexity Tracking

| Choice | Why Needed | Simpler Alternative Rejected Because |
|---|---|---|
| Seven packages in slice 1 | Principle II needs a real and a fake adapter per port, plus mechanical boundaries | One package with folders cannot enforce "core imports no vendor SDK" |
| Fake OIDC issuer | Tests and the demo need sign-in without a bypass flag (ADR-0013) | A bypass flag is a production foot-gun |
