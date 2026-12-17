# Observability

[Back to the layer map](../agent-platform-layers.md). Source: [ADR-0127](../../adr/0127-agent-gateway-and-layer-map.md).

Observability shows what happened inside a turn. It uses traces, so one request can be followed across parts.

## Owner

Both (core and gateway).

## Ports

OTLP spans (ADR-0111), linked by trace id across the two

- OTLP audit spans ([ADR-0111](../../adr/0111-audit-spans.md)).

## Built today and planned

State: **Built**.

Built. Spans are a projection of the audit log, exported as OpenTelemetry GenAI spans.

Cards that change this layer:

- TASK-201: the gateway emits its own spans.
- TASK-200: trace context is passed through under the 2026-07-28 revision.

## Reference pattern

- **What the hosted reference service does:** A managed service collects traces and metrics for agent runs.
- **What infra-plane does:** Infra-plane exports standard OTLP spans to any trace store.
- **Where they differ:** The Audit page joins the core and gateway views by trace id.
