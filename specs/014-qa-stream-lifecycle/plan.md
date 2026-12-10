# Implementation Plan: Q&A stream lifecycle

**Branch**: `task-20-qa-stream-lifecycle` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/014-qa-stream-lifecycle/spec.md`

## Summary

Add the inventory stream's heartbeat to the Q&A turn stream, share the constant, make shutdown
wait for `qa.idle()` beside `gate.idle()`, and test a mid-answer client abort. Server-only.

## Technical Context

**Language/Version**: TypeScript, Node 26 (ADR-0012); Hono `streamSSE`

**Primary Dependencies**: none new

**Storage**: unchanged

**Testing**: vitest in `apps/server/test/qa-api.test.ts` (fake LLM, fake sources, `qaFixture`);
e2e by the orchestrator

**Project Type**: monorepo; change in `apps/server`

**Constraints**: event order unchanged; no new configuration

**Scale/Scope**: 3 to 4 source files, 1 to 2 test files

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Checked against `.specify/memory/constitution.md` v1.0.0.

- **I. No site-specific or personal data**: PASS.
- **II. Ports and adapters**: PASS. No port change; `qa.idle()` is an existing service method.
- **III. Gate every write at the tool**: PASS. The abort test proves the single audit entry holds.
- **IV. Cite or abstain**: N/A.
- **V. Vertical slices, done in full**: PASS.
- **ADRs**: none affected.

Post-design re-check: PASS.

## Design

### Heartbeat (FR-001, FR-002)

- Move `HEARTBEAT_MS` to a small shared module (for example `apps/server/src/api/sse.ts`), and
  import it in `inventory.ts` and `qa.ts`. Keep `inventory.ts` re-exporting it if a test imports
  it from there.
- In the `/turns` `streamSSE` callback: start
  `setInterval(() => { chain = chain.then(() => open ? stream.write(": heartbeat\n\n") : undefined).catch(() => { open = false; }) }, HEARTBEAT_MS)`
  right after `send` is defined; `clearInterval` in a `finally` around the run, so an abort or a
  throw stops it too.
- Test: vitest fake timers if the route test harness allows them (the SSE body must be read while
  advancing time), or make the interval injectable through the route's deps with a small value in
  the test. Pick the one that keeps the test deterministic; record the choice in the commit.

### Shutdown (FR-003)

- Expose the Q&A service's `idle` to `index.ts`. Options in order of preference: `createApp`
  already receives or builds `qaService`; build it once where `index.ts` can hold it (for example
  return `{ app, qaService }` or accept a prebuilt service in `AppDeps`). Do not create two
  services.
- Extract the wait into a pure helper, for example
  `export const drain = (work: Promise<unknown>[], graceMs: number) => Promise.race([Promise.all(work), sleep(graceMs)])`,
  used by `shutdown` with `[gate.idle(), qaService.idle()]`; unit-test it with fake timers.

### Client abort (FR-004)

In `apps/server/test/qa-api.test.ts`: start a turn with a fake LLM that streams slowly enough to
abort after the first `sentence` event (use an `AbortController` on the request, or cancel the
response body reader). Then await `qaService.idle()` (or poll the store with a bounded wait) and
assert: answer `state: "answered"`, `level3` in `finished | deadline`, the conversation's
`runningAnswerId` is null, one `qa.ask` audit entry for the turn.

## Project Structure

```text
apps/server/src/api/{qa,inventory}.ts (+ shared sse constant module)
apps/server/src/{index,app}.ts
apps/server/test/qa-api.test.ts (+ a small shutdown-helper test)
```

## Complexity Tracking

None.
