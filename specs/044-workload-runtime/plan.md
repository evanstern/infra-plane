# Implementation Plan: Workload runtime

**Branch**: `claude/project-thread-ke5s57` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/044-workload-runtime/spec.md`

## Summary

A runtime-neutral **workload-runtime port** (ADR-0026, written here) with a **Docker adapter**
over the Engine HTTP API through a read-limited relay (Operator, OC-4) and a **fake adapter**. A
core **runtime inventory service** polls hosts; restart and stop become **plan actions** through
the built gate, which is split into action families with the VM family unchanged. Reads are served
over HTTP, MCP and as a live Q&A source; the Stack page, the stack level of the estate tree and
the Logs tab sit in TASK-97's frame. Decisions: [research.md](research.md).

## Technical Context

**Language/Version**: TypeScript on Node, as the monorepo

**Primary Dependencies**: none new; the Docker adapter uses `fetch`/`undici` already in use (as the
Proxmox client does), with optional mTLS per host

**Storage**: none new; plan records gain the workload target variant

**Testing**: vitest; a port contract suite run against both adapters (the Docker adapter against a
local HTTP fixture server replaying recorded Engine API answers); gate tests; API and MCP tests in
apps/server/test; Playwright e2e in CI only

**Target Platform**: the existing container deployment

**Project Type**: Turborepo monorepo web service

**Performance Goals**: Stack page with 30 workloads within 2 s (SC-003)

**Constraints**: no exec/create/remove/pull anywhere (FR-002); no site data; no real host touched
by tests (OC-4); secrets from the environment only

**Scale/Scope**: up to 20 hosts, 300 workloads

## Constitution Check

- [x] **I. No site data:** hosts come from a deployment file; fixtures use `docker-example-01`,
      `example.internal`.
- [x] **II. Ports and adapters:** a new port with `capabilities()`, a contract suite, two adapters;
      runtime-neutral by the operator's rule; recorded as ADR-0026.
- [x] **III. Gate writes at the tool:** restart and stop are plan actions with approval, drift and
      audit; the port has no other write.
- [x] **IV. Cite or abstain:** workload state reaches Q&A as a live source with read time.
- [x] **V. Vertical slices:** port, adapters, core, gate, API, MCP, Q&A source, web, e2e.

## Project Structure

```text
docs/adr/0026-workload-runtime-port.md          # NEW
docs/runtime-relay.md                            # NEW: relay allow-list, example compose (placeholders)
packages/contracts/src/runtime.ts                # NEW wire schemas; plans.ts + actions; errors.ts + codes
packages/core/src/ports/workload-runtime.ts      # NEW port
packages/core/src/app/runtime-inventory.ts       # NEW service
packages/core/src/app/gate.ts (+ gate-families/) # action families; VM family moved; workload family
packages/core/src/domain/plan.ts, fingerprint.ts # target union; workload fingerprint
packages/core/test/runtime-port-contract.ts      # shared contract suite
packages/runtime-fake/                           # NEW adapter + control
packages/runtime-docker/                         # NEW adapter (+ test fixture server)
packages/source-runtime/                         # NEW live context source
apps/server/src/config.ts, app.ts                # IP_RUNTIME_HOSTS_FILE, IP_RUNTIME, wiring
apps/api/src/api/runtime.ts                      # NEW routes
apps/mcp/src/tools/runtime.ts                    # NEW tools
apps/web/...                                     # Stack page, tree level, Logs tab (after TASK-97)
e2e/runtime.spec.ts                              # NEW
```

## Phases

1. **Decision and contracts.** ADR-0026; wire schemas, plan actions, error codes; the port types;
   the contract suite (red).
2. **Adapters.** Fake (with control and demo data); Docker (Engine API client, compose-label stacks,
   log frame decoding, mTLS option) against a fixture server. Both pass the suite.
3. **Core.** Runtime inventory service; gate action families (VM unchanged) and the workload family;
   live Q&A source package.
4. **Server, API, MCP.** Config and wiring; HTTP routes and SSE; MCP tools; `plan_change` actions;
   relay doc; demo stack config.
5. **Web** (after TASK-97). Estate tree stack level; Stack page; Logs tab; VM Overview stacks;
   workload actions that make a plan.
6. **E2E and timeline.** `e2e/runtime.spec.ts` on the fake runtime; timeline summary words and
   entity key (if TASK-69 merged); README.

## Complexity Tracking

The gate refactor into action families is the one structural change. It is justified by R4 and
bounded by the rule that every existing gate test passes unchanged.
