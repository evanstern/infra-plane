# Feature Specification: More agent runtimes (Paperclip, then OpenClaw)

**Feature Branch**: `claude/project-thread-7hqide` (task TASK-55)

**Created**: 2026-12-12

**Status**: Draft

**Input**: TASK-55, wave 3 lane D. Outcome: the same agent tasks run on other runtimes with no
core change. It builds on:

- the agent-runtime port (`packages/core/src/ports/agent-runtime.ts`, ADR-0008, spec 052) and
  its contract suite;
- the Hermes adapter (`packages/agent-runtime-hermes`) as the pattern for an HTTP adapter whose
  wire field names are isolated in one `fields.ts` until a live run confirms them;
- the agent-runs wiring in `apps/server/src/agent-runtime-wiring.ts` and the "Check a VM" task.

## Operator answers

- **Second runtime: Paperclip first** (decision card, 2026-12-12 09:53Z, W3-OC-2). OpenClaw
  follows in the same card, as the card's scope names both adapters.
- **Standing rules:** every integration is a port with pluggable adapters and well-documented
  configuration; each adapter ships against fixtures, and a live run against a real runtime
  needs Evan's go-ahead (W3-OC-3).

## Decisions this spec makes

- **D1. No core change.** Both adapters implement `AgentRuntimePort` as it is. If an adapter
  cannot honour a method, it says so through `capabilities()` and throws `Unsupported`; the
  port does not grow. A port change, if one proves unavoidable, is a deviation with reasons.
- **D2. Paperclip adapter (`packages/agent-runtime-paperclip`).** Paperclip models work as
  issues assigned to agents in a company.
  - `submit` creates an issue in a configured company and project, assigned to a configured
    agent, with the task as the body and the context ids in a fenced metadata block. The
    idempotency key is stored on the issue (label or metadata field, whichever the API offers;
    `fields.ts`), and `submit` first looks it up, so a replay returns the same run.
  - `get` maps the issue status to `AgentRunState` (`fields.ts` holds the mapping table:
    backlog/todo → submitted, in progress → working, blocked or waiting-on-human →
    input-required, done → completed, cancelled → canceled; anything unknown → working).
    `result` is the last agent comment once the issue is done or blocked.
  - `events` is polled: issue comments become `message` events and status changes become
    `status` events, ordered by time, with `seq` from a stable per-run counter derived from
    comment and activity ids. Capabilities: `stream: false`, `cancel: true` (sets the issue
    cancelled), `resume: true` (posts the message as a comment and moves the issue back to
    in progress).
  - Config: `IP_PAPERCLIP_URL`, `IP_PAPERCLIP_API_KEY` (from the deployment's secret store,
    never in the repo), `IP_PAPERCLIP_COMPANY`, `IP_PAPERCLIP_PROJECT` (optional),
    `IP_PAPERCLIP_AGENT`.
- **D3. OpenClaw adapter (`packages/agent-runtime-openclaw`).** OpenClaw runs agents behind a
  gateway that speaks a WebSocket protocol (and HTTP on the same port).
  - `submit` opens a session (or reuses one keyed by the idempotency key) and sends the task
    as an agent turn; the session key is the run ref.
  - Events stream over the gateway socket and are buffered per run (`stream: true`); tool
    starts and ends map to `tool.started` / `tool.completed`, assistant text to `message`, and
    run lifecycle to `status`. `cancel` aborts the run; `resume` sends a follow-up turn.
  - Wire method and field names live in `fields.ts` and are assumptions until a live run.
  - Config: `IP_OPENCLAW_URL`, `IP_OPENCLAW_TOKEN`, `IP_OPENCLAW_AGENT` (optional).
- **D4. Choosing a runtime.** `IP_AGENT_RUNTIME` accepts `paperclip` and `openclaw` besides
  `hermes` and `fake`. Settings → Agent runtimes shows the configured runtime, its
  capabilities and a "Check" that calls a cheap read (list or ping) on the runtime. One runtime
  at a time stays the rule; several at once is out of scope.
- **D5. Fixture servers and contract.** Each adapter has a fixture server (HTTP for Paperclip;
  WebSocket for OpenClaw) and runs the shared agent-runtime contract suite against it. CI never
  needs a real runtime. Capability-dependent contract cases follow `capabilities()`.
- **D6. Run page.** The existing run view already renders port events; it gains the runtime
  name and, for Paperclip, a link to the issue (a URL built from `IP_PAPERCLIP_URL`, shown as
  text only, not fetched).
- **D7. Docs.** `docs/agent-runtimes.md` gets a section per adapter: what to configure, how the
  states map, what is assumed until a live run, and an AI-guided setup checklist. ADR-0072
  records D1-D3 (adapters behind an unchanged port; poll versus stream).

## User Scenarios & Testing

### User Story 1: Run "Check a VM" on Paperclip (P1)

**Acceptance**

1. With `IP_AGENT_RUNTIME=paperclip` against the fixture, starting "Check a VM" from a VM page
   creates one issue; the run page shows the issue's comments as messages and ends completed
   when the fixture marks the issue done.
2. Starting it again with the same idempotency key returns the same run, and no second issue
   exists.
3. A fixture issue that moves to blocked shows the run as input-required; Resume posts a comment
   and the run continues.

### User Story 2: Run it on OpenClaw (P1)

**Acceptance**

1. With `IP_AGENT_RUNTIME=openclaw` against the fixture, the run streams tool and message
   events and completes; Cancel stops a running one.

### User Story 3: Settings shows the runtime (P2)

**Acceptance**

1. Settings → Agent runtimes shows the configured runtime, its capabilities, and Check's
   result; an unreachable runtime shows `Unreachable` without leaking the API key.

### Edge cases

- Paperclip returns an unknown status: the run reads working and the raw status is shown.
- The OpenClaw socket drops mid-run: the adapter reconnects once and resumes buffering; if that
  fails, `get` reports the last known state and `events` reports an `error` event.
- A key or token is missing: startup refuses the runtime with a config error naming the
  variable only.

## Requirements

- **FR-1** Both adapters pass the shared agent-runtime contract suite against their fixtures.
- **FR-2** No change to `AgentRuntimePort` or to core's agent-run service.
- **FR-3** Secrets are read from env vars only and never logged or shown.
- **FR-4** The e2e runs "Check a VM" on the Paperclip fixture end to end.
- **FR-5** `docs/agent-runtimes.md` documents both adapters and their assumptions.

## Success Criteria

- "Check a VM" completes on Paperclip and on OpenClaw fixtures with no core change.

## Assumptions

- Wire names for both runtimes are taken from their public docs as of 2026-12 and kept in each
  adapter's `fields.ts`; a live run (with Evan's go-ahead) confirms or corrects them.
