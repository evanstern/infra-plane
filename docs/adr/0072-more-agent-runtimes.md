---

number: 0072
title: More agent runtimes as adapters behind an unchanged port, polled for Paperclip and streamed for OpenClaw
date: 2026-12-12
status: Accepted
tags: [architecture, agents, ports]
---

# ADR-0072: More agent runtimes as adapters behind an unchanged port, polled for Paperclip and streamed for OpenClaw

## Context

ADR-0008 put agent runtimes behind `AgentRuntimePort` in A2A vocabulary, and spec 052 shipped
Hermes and a fake. The operator picked Paperclip as the second runtime, OpenClaw to follow
(W3-OC-2), and fixed the standing rules: each integration is a port with adapters, each adapter
ships against fixtures, and a live run needs the operator's go-ahead (W3-OC-3). Spec 079 (TASK-55)
adds the two adapters.

## Decision

1. **The port does not change.** Both adapters implement `AgentRuntimePort` as it is. What an
   adapter cannot do shows in `capabilities()` and throws `Unsupported`. A cheap reachability read
   for Settings is an optional `probe()` on the adapter, not a port method.
2. **Paperclip is polled.** It models work as issues assigned to an agent in a company, and has
   no event stream. `submit` creates an issue (idempotency key as a key-value label, looked up
   first), `get` maps the issue status, `events` rebuilds the run's events from comments and
   status on each call, `cancel` sets the issue cancelled, `resume` comments and moves it back to
   in progress. `stream: false`.
3. **OpenClaw is streamed.** The gateway speaks a WebSocket protocol. The adapter keeps one
   socket, buffers each run's events (tool start and end, assistant text, lifecycle), and serves
   them from the buffer; `cancel` aborts the run, `resume` sends a follow-up turn. `stream: true`.
4. **Wire names are isolated and assumed.** Each adapter has a `fields.ts` that names every wire
   field it reads and the public docs it was taken from. A live run, with the operator's go-ahead,
   confirms or corrects them; no code outside `fields.ts` should need to change.
5. **One runtime at a time.** `IP_AGENT_RUNTIME` accepts `paperclip` and `openclaw` besides `fake`.
   Secrets are read from the environment and never logged or shown.

## Consequences

- Core and the agent-run service are untouched; the run follower polls both adapters as it does
  Hermes.
- CI runs the shared contract suite against a fixture server per adapter and never needs a real
  runtime.
- A wrong assumed field name degrades to an empty value (as in Hermes), not an exception; the
  live run is where it is found.
