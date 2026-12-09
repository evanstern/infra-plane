---

number: 0012
title: TypeScript end to end, one process, one database
date: 2026-12-09
status: Accepted
tags: [architecture, stack]
---

# ADR-0012: TypeScript end to end, one process, one database

## Context

ADR-0003 says infra-plane builds its own API, UI, MCP server and agent tooling. The first slice
(TASK-7) needs a language and a set of foundations for all four. The MCP SDK, the UI and the API
should share types, so one change to an operation reaches every surface.

## Decision

1. **Language:** TypeScript on the current Node LTS line, in a pnpm workspace.
2. **One process.** Hono serves the HTTP API, the MCP endpoint (Streamable HTTP, official MCP
   TypeScript SDK) and a server-rendered React Router UI. All three call the same application
   operations in the core package.
3. **One database.** PostgreSQL, reached only through the built-in record-store adapter
   (ADR-0011).
4. **Package boundaries enforce ADR-0005.** The core package declares no vendor dependency.
   Each adapter is its own package. A CI check fails when the core imports an adapter package
   or a vendor SDK.
5. **Versions** are pinned in `package.json` and the lockfile, and updated by pull request.

## Consequences

- One language for the UI, the API and the MCP tools. The surfaces cannot drift apart, because
  they share one operation layer.
- The MCP TypeScript SDK is the reference implementation, so new protocol features land there
  first.
- The runtime is heavier than a single static binary. ADR-0014 ships it as a container image.
- Splitting into several services later remains possible, because the ports are already the
  seams.

## References

- ADR-0003 (build product layers), ADR-0005 (ports and adapters), ADR-0011 (record ownership).
- specs/001-vm-lifecycle/research.md.
