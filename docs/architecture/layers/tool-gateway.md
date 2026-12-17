# Tool gateway

[Back to the layer map](../agent-platform-layers.md). Source: [ADR-0127](../../adr/0127-agent-gateway-and-layer-map.md).

The tool gateway is the front door for tools. It authenticates callers, forwards calls to upstream tool servers and applies hooks and limits.

## Owner

Gateway.

## Ports

caller auth, upstream (ADR-0070); tool search; hooks

- Caller-auth and upstream ports ([ADR-0070](../../adr/0070-mcp-auth-gateway.md)).
- Tool search port and request and response hooks, planned.
- Pass-through tools and plugins ([ADR-0071](../../adr/0071-pass-through-tools.md), [ADR-0117](../../adr/0117-out-of-process-adapter-plugins.md)).

## Built today and planned

State: **Partial**.

An MCP auth gateway with pass-through tools and an audit chain exists. It is closed by default and has a tool policy. It does not yet have bundles, tool search or rate limits.

Cards that change this layer:

- TASK-201: the `packages/gateway` package.
- TASK-204: bundles, tool search and rate limits.
- TASK-200: the MCP 2026-07-28 revision, served beside the 2025 one.
- TASK-215: the gateway container (`IP_ROLE=gateway`).

## Reference pattern

- **What the hosted reference service does:** A managed tool gateway fronts tool servers with auth, search and limits.
- **What infra-plane does:** Infra-plane has an MCP auth gateway today and moves it into its own package. Its own MCP server becomes one upstream.
- **Where they differ:** The gateway can run in the same process first and as its own container later. Degraded mode applies when it is unreachable.
