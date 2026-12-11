# Implementation Plan: Agent-runtime port and the first adapter

**Spec:** 052 · **Card:** TASK-54

## Summary

A runtime-neutral port, a fake and a Hermes adapter, a core run service with a follower that
turns `plan_change` results into an input-required pause, provisioning in Settings, and the
first slice: "Check this VM" with Agents and run pages and a `run.waiting` inbox kind.

## Technical context

TypeScript, zod 4, Hono API, React Router 8 SSR, shadcn/ui, Vitest, Playwright e2e on the demo
stack with the fake runtime. Hermes HTTP via `fetch`; SSE parsed by a small reader in the
adapter (no new dependency unless one is already in the lockfile).

## Design

- `packages/contracts/src/agent-runs.ts`: run state, event union, run view, runtime view, start
  request.
- `packages/core/src/ports/agent-runtime.ts`: the port and its errors.
- `packages/core/src/app/agent-runs/`: `runtimes.ts` (configured runtimes as records, key issue
  via agent-keys), `runs.ts` (start, get, list, cancel, resume-on-plan-decision), `follower.ts`
  (polls `events` while non-terminal, writes events, detects `plan.proposed`), `inbox-kind.ts`
  (`run.waiting`).
- Plan decisions: the existing approve/reject path notifies the run service by plan id.
- `packages/agent-runtime-fake`, `packages/agent-runtime-hermes` (fixtures under `test/fixtures`).
- `apps/api`: `GET/POST /api/agents/runtimes`, `GET /api/agents/runs`, `POST /api/agents/runs`,
  `GET /api/agents/runs/:id`, `POST /api/agents/runs/:id/cancel`. Audit names `agent.*`.
- `apps/server`: wires adapters by configured kind; the demo stack configures the fake.
- `apps/web`: Agents page (top-bar link through `sections.ts` available flag), run page, Settings
  > Agent runtimes, "Check this VM" on the VM page, `run.waiting` evidence component.
- `packages/ui`: Run family pill, tool row.

## Phases

1. Contracts, port, fake adapter, core run service and follower, API (US1, US2, US4 core).
2. Hermes adapter with fixtures (SC2).
3. Web and UI: pages, Settings, VM button, inbox kind, Run pill, e2e, screens.

## Gates

`pnpm check` (baseline store-postgres only), deny-list, MCP golden unchanged, token check,
no live runtime run.
