# Implementation Plan: More agent runtimes (Paperclip, then OpenClaw)

**Spec**: [spec.md](spec.md). Task TASK-55, spec 079. Decision record: ADR-0072.

## Summary

Two more adapters behind the unchanged `AgentRuntimePort`: `packages/agent-runtime-paperclip`
(REST, polled) and `packages/agent-runtime-openclaw` (gateway WebSocket, buffered stream). Each
isolates its assumed wire names in `src/fields.ts` and ships a fixture server (HTTP; WebSocket
with `ws`) that the shared contract suite runs against. `IP_AGENT_RUNTIME` selects one;
Settings → Agent runtimes shows its capabilities and a Check; the run page shows the runtime and
the Paperclip issue URL as text. "Check a VM" runs end to end on the Paperclip fixture.

## Technical context

- **Language/stack**: TypeScript, Hono, `node:http` fixtures, `ws` (already in the lockfile,
  used by `apps/server`; the OpenClaw package depends on it, so the lockfile gains a workspace
  link and a dependency edge to an existing version only).
- **Storage**: none new. The configured runtime is an `agent-runtime` record, added at start-up
  like the demo's fake one.
- **Testing**: vitest per package (unit, contract, fixture-server), server tests (config,
  wiring, API), web tests, Playwright e2e on the Paperclip fixture.

## Patterns to follow (grounded in the code)

| Need | Pattern |
| --- | --- |
| Adapter shape, `fields.ts` of assumed names, fixture tests | `packages/agent-runtime-hermes` |
| Contract suite | `packages/core/test/contract/agent-runtime.contract.ts` |
| Kind list, record, factory per kind | `AGENT_RUNTIME_KINDS` (contracts), `packages/core/src/app/agent-runs/runtimes.ts`, `apps/server/src/agent-runtime-wiring.ts` |
| Config enum, production refusal, demo control ports | `apps/server/src/config.ts` (`IP_AGENT_RUNTIME`), `apps/server/src/index.ts` |
| Settings section | `apps/web/app/components/agents/agent-runtimes.tsx`, `lib/api.ts` |
| Run page | `apps/web/app/routes/agents.runs.$id.tsx` |
| Boundary rules, tsconfig references | `scripts/check-boundaries.mjs`, root and `apps/server` `tsconfig.json` |

## Design

- **Port unchanged (D1).** Paperclip has no stream: `capabilities()` says `stream: false`, and
  `events` is rebuilt from the issue's comments and status on each call, with `seq` derived from
  the comments' order so a cursor survives. OpenClaw streams: the adapter keeps one gateway
  socket, buffers each run's events, and `events` serves the buffer.
- **Check without a port change.** An adapter may expose an extra `probe()` (Hermes already
  does). The runtime service gains `check(id)`, which calls `probe()` when the adapter has one
  and otherwise reports reachable; `capabilities()` is already on the port. The service's list
  view is the only core addition, and it is not the run service (FR-2).
- **Configuration.** `IP_AGENT_RUNTIME=paperclip|openclaw` plus the variables of D2/D3. Secrets
  are read from the environment into config and handed only to the adapter factory; errors name
  the variable. The configured runtime is added at start-up (`paperclip` / `openclaw` record).
- **Demo and e2e.** `IP_PAPERCLIP_FIXTURE_PORT` (development only; refused in production) makes
  the server start the package's fixture Paperclip on that loopback port; the e2e stack then
  sets `IP_PAPERCLIP_URL` to it. `deploy/compose.paperclip.yaml` overrides the demo's
  `IP_AGENT_RUNTIME`. `e2e/paperclip.spec.ts` skips itself unless the stack's runtime is the
  Paperclip fixture; the existing fake-runtime specs are untouched.
- **Run page.** Shows "Runtime: name (kind)" and, for Paperclip, the issue URL built from the
  runtime's base URL and the run's external ref, as text.

## Risks

- Wire names are assumptions until a live run (fields.ts headers; docs/agent-runtimes.md).
- OpenClaw device-pairing may be required for a non-loopback gateway; the adapter sends a token
  only and says so in its header.
