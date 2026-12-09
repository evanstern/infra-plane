---

number: 0008
title: Agent-runtime port in A2A vocabulary
date: 2026-12-08
status: Accepted
tags: [architecture, agents]
---

# ADR-0008: Agent-runtime port in A2A vocabulary

## Context

Long-running work, such as investigating an alert, patching hosts or writing a weekly digest,
suits an agent runtime: Paperclip, Hermes Agent, OpenClaw and others. Paperclip in particular
is a full agent harness with an org chart, budgets and approvals. Adopting any one of them as a
dependency would be lock-in.

A2A (Agent2Agent) 1.0 defines a durable task model: submit, get, cancel, subscribe, and resume
from `input-required`. No surveyed runtime implements A2A fully yet. Each one exposes the same
capabilities through its own API: Hermes' runs API, OpenClaw's gateway RPC, and Paperclip's
issues REST API. A2A does not cover tool provisioning or scheduling.

## Decision

- Agent runtimes are adapters behind an agent-runtime port. None is a dependency.
- The port uses A2A's vocabulary and task states: submitted, working, input-required,
  completed, failed, canceled.
- Port operations:
  - `submit(task, context, idempotency key)` returns a task id.
  - `get(task)` returns the task's state and results.
  - `events(task)` streams progress, or polls where a runtime has no stream.
  - `cancel(task)` stops the task.
  - `resume(task, message)` continues a task paused in input-required.
  - `capabilities()` reports what the runtime supports.
- Each adapter targets its runtime's own API. A generic A2A adapter can replace them later
  without changes to the core.
- **Scheduling belongs to infra-plane.** Recurring work is an infra-plane schedule that calls
  `submit`. Runtime cron and Paperclip routines are not used for it.
- **Tools are provisioned once per runtime, at adapter install.** Each adapter registers
  infra-plane's MCP server address and a key specific to that runtime. infra-plane audits
  every tool call by key.
- The first adapter is Hermes Agent, whose runs API maps almost one to one. OpenClaw and
  Paperclip follow.

## Consequences

- Approvals for write actions are not modelled in the port. They live in infra-plane's tools
  (ADR-0009); the port only needs `input-required` and `resume`.
- A runtime's extra features, such as Paperclip's budgets and org chart, stay available when
  that runtime is chosen, but the core never relies on them.

## References

- A2A specification: https://a2a-protocol.org/latest/specification/
- Hermes Agent API server: https://hermesagent.com/docs/user-guide/features/api-server
- OpenClaw gateway RPC: https://docs.openclaw.ai/gateway/protocol/rpc-session-control
- Paperclip issues API: https://docs.paperclip.ing/reference/api/issues
