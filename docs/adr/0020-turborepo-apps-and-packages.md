---

number: 0020
title: Turborepo workspace with separate apps and shared packages
date: 2026-12-10
status: Proposed
tags: [architecture, stack, tooling]
---

# ADR-0020: Turborepo workspace with separate apps and shared packages

This ADR refines the package layout of ADR-0012. It does not supersede it: item 2 of ADR-0012
(one process) stands.

## Context

The repository is one pnpm workspace. The root `check` script runs lint, the boundary and token
checks, `tsc -b` across project references, the web build and Vitest, in that order, every
time. `apps/server` holds the API, MCP, auth and wiring together, `apps/web` holds the UI, and
`packages/core` plus eleven adapter packages hold the rest. There is no task runner and no
shared UI or contract package.

The operator proposed a Turborepo monorepo with separate apps for api, web and mcp and shared
packages for configuration, components, contracts and logic. "Logic" already has a home:
`packages/core` holds the operations the API, the MCP tools and the UI loaders all call.

Separate apps can mean separate packages in one process, or separate processes. Today the UI's
loaders call core operations in-process through `WebLoadContext`; separate processes would
turn each into an HTTP call with its own session forwarding, error mapping and readiness
ordering, and the deployment (ADR-0014, ADR-0016) is one container behind one authenticating
proxy. The operator chose "One process, one image" on a decision card on 2026-12-10. The API
stays on Hono on the recommendation of the decision record.

## Decision

1. **Turborepo over the existing pnpm workspace.** pnpm stays the package manager. Every
   package declares its own `build`, `typecheck`, `test` and `lint` scripts; `turbo.json`
   declares the task graph; the root scripts and CI call `turbo run`. Caching is local and in
   CI through the runner's cache. There is no remote cache service.
2. **Layout.**

   ```
   apps/
     api      HTTP API routes, auth, the Q&A stream emitter
     mcp      MCP tools and the Streamable HTTP endpoint
     web      React Router 8, server-rendered
     server   composition root: builds the adapters, mounts api, mcp and web
   packages/
     contracts   zod schemas, inferred types and error codes for every wire surface
     ui          shadcn primitives, the Signal design-system components, AI Elements patterns, tokens
     config      shared TypeScript, Biome and Tailwind configuration
     core        domain, application operations and ports, as today
     <adapters>  the eleven adapter packages, as today
   ```

3. **One process, one image.** `api`, `mcp` and `web` are separate workspace packages, each
   exporting a request handler. `apps/server` mounts them in the one server process. The
   single-container deployment stays.
4. **The API stays on Hono.**
5. **Dependency rule.** `contracts` depends on zod and nothing else (ADR-0021). Every app and
   the core may import it. ADR-0005 holds: the core imports no adapter and no vendor SDK, and
   the boundary check is extended to say so.
6. ADR-0017 (native builds, doc-only skip) is unaffected.

## Consequences

- Checks run per package and are cached, so unchanged packages are skipped. The gain is modest
  at thirteen packages and grows with the split.
- Root-level Vitest and the `tsconfig.test.json` arrangement from spec 010 are split per
  package. The work is mechanical but touches every package.
- Splitting an app out into its own process later is a change to the composition root.
- The Dockerfile may later use `turbo prune` to shrink the build context; that is not part of
  this decision.

## References

- ADR-0005 (ports and adapters), ADR-0012 (TypeScript stack), ADR-0014, ADR-0016, ADR-0017,
  ADR-0021.
- `docs/decisions/task-30-chat-stack-and-monorepo.md`, decisions D3 and D4, Q1 and Q3.
