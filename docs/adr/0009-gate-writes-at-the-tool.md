---

number: 0009
title: Gate every write action at infra-plane's tools
date: 2026-12-08
status: Accepted
tags: [security, agents]
---

# ADR-0009: Gate every write action at infra-plane's tools

## Context

Write actions (changing a VM, deploying a stack, editing DNS) can be triggered by a person in
the UI, by an agent runtime working a task, or by any MCP client that reaches infra-plane's
tools directly. Agent runtimes offer their own approval prompts. Paperclip, for example, has
per-action "Ask first" permissions. A gate inside a runtime covers only calls made through that
runtime. The documented safety patterns for ops agents are plan-then-apply, per-tool approval,
short-lived credentials and audit.

## Decision

- Every write action is exposed as two tools:
  - `plan_change` validates the request and returns a plan id with a human-readable plan.
    It changes nothing.
  - `apply_change` accepts only a plan id the operator has approved, and only once.
- A plan's approval is recorded in infra-plane, with who approved it and when.
- When an agent task produces a plan, the task pauses in `input-required` (ADR-0008).
  infra-plane resumes it after the operator approves.
- Every tool call is written to infra-plane's audit log with the caller's key, the arguments,
  the plan id and the outcome.
- For infra-plane's MCP server, runtime-side approval prompts are switched off (for example
  Hermes `trust: full`), so the operator approves once, in one place.

## Consequences

- The same gate holds for every caller: the UI, any agent runtime, and direct MCP clients.
- Each write tool needs a plan format a person can read and approve.
- Plans must expire and must be invalidated when the target's state drifts between plan and
  apply.

## References

- OWASP Top 10 for Agentic Applications: https://genai.owasp.org/
- Terraform plan/apply model: https://developer.hashicorp.com/terraform/cli/commands/plan
