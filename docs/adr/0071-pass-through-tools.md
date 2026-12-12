---

number: 0071
title: Pass-through tools, an ext namespace, operator-offered, change tools by plan and untrusted results
date: 2026-12-12
status: Accepted
tags: [architecture, mcp, assistant, gate, security]
---

# ADR-0071: Pass-through tools, an ext namespace, operator-offered, change tools by plan and untrusted results

## Context

ADR-0070 made infra-plane the front door of internal MCP servers as a proxy. Operators also want
infra-plane's own agents to use those tools. A server's own hints about whether a tool is safe are
not believed (capabilities.md), and a result from an outside server is data an attacker may shape.

## Decision

1. **Namespace.** Offered tools are operations `ext.<server>.<tool>` (MCP name
   `ext_<server>_<tool>`), built per request from the gateway's upstreams. They never shadow core
   operations.
2. **Offered by the operator.** A tool exists only when the upstream is enabled, the gateway policy
   allows it, and the operator offered it with an effect class (`change` default, `read`). Agent
   keys need the `ext:*` or `ext:<server>` tool-set entry and the server in `upstreams`; the default
   tool set has none. No gateway, no ext tool.
3. **Same relay.** Calls run through the in-process gateway relay, so policy and audit are those of
   `/mcp/gateway/:upstream`, with the calling surface and operation recorded.
4. **Change tools make a plan.** Family `ext`, action `ext.call`, unguarded, no inverse. It runs
   only after approval.
5. **Results are untrusted.** They render only as a table (flat array, 200 rows) or text (32 KB,
   with a notice), are wrapped as untrusted data, and the turn's tool set is fixed at its start.

## Consequences

- One new plan action and three error codes; the default tool set and its goldens keep their size.
- A `read` effect skips approval: the operator accepts the risk, and Settings warns.
- In-process calls open no upstream session, so session-requiring servers are unsupported.

## Alternatives considered

- Believing `readOnlyHint`: rejected, a server can lie.
- Re-exporting every allowed tool: rejected, the operator should choose what agents see.
