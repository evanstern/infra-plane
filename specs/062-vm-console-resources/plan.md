# Implementation Plan: VM console and resource views

**Branch**: `claude/project-thread-7hqide` | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md)

## Summary

Capability-gated additions to the hypervisor port (resources, metrics, resize, console; ADR-0034),
implemented in the fake and the Proxmox adapter; a media-server port with a fake and Emby (pending
Q-B); core resource views and right-sizing rules; a `vm.disk.grow` gate family; an operator-only,
audited console session proxied over a server websocket with noVNC in the page; a Resources tab;
read operations. Decisions: [research.md](research.md).

## Technical Context

**Language/Version**: TypeScript on Node. **Dependencies**: new: a websocket server adapter for Hono
on Node and the noVNC client (R4). **Storage**: none new (console sessions in the audit log).
**Testing**: vitest, contract suites, fixture servers, a fake RFB websocket; e2e in CI.
**Constraints**: no credential, ticket or hypervisor address in the browser; no live Proxmox or
media-server calls; operator-only console.

## Constitution Check

- [x] I. No site data: credentials by env name; placeholders.
- [x] II. Ports and adapters: capabilities on the hypervisor port; new media-server port with fake.
- [x] III. Gate writes: disk growth is a plan; console is operator-only and audited.
- [x] IV. Cite or abstain: resource reads cited with read time.
- [x] V. Vertical slice: port, adapters, core, API, operations, web, e2e.

## Project Structure

```text
docs/adr/0034-vm-console-and-resource-capabilities.md
docs/console.md
packages/contracts/src/vm-resources.ts, plan actions (+ vm.disk.grow), codes
packages/core/src/ports/hypervisor.ts (+ capabilities, methods), media-server.ts
packages/core/src/app/vm-resources.ts, rightsizing.ts, gate-disk.ts, console-sessions.ts
packages/core/src/app/operations/vm-resources.ts
packages/hypervisor-fake, hypervisor-proxmox (+ methods), media-fake/, media-emby/
apps/server/src/console-wiring.ts, config.ts; apps/api/src/api/vm-resources.ts, console.ts (ws)
apps/web/... Resources tab, Console view, Grow disk
e2e/vm-resources.spec.ts
```

## Phases

1. ADR-0034, contracts, port additions, contract suites, fake hypervisor additions, media port and fake.
2. Proxmox adapter additions (fixtures), Emby adapter.
3. Core: views, right-sizing, gate family, console sessions, operations.
4. Server and API: config, wiring, routes, websocket proxy.
5. Web: Resources tab, Console view, Grow disk; e2e; docs.
