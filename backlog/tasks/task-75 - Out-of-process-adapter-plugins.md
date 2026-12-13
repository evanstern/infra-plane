---
id: TASK-75
title: Out-of-process adapter plugins
status: Done
assignee:
  - '@claude'
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-13T17:43:38Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-6
dependencies: []
ordinal: 74000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Third parties can ship adapters without forking infra-plane.

**Scope (from the design research feature map):**
- Adapter model as pluggable out-of-process providers (J1).

**Builds on:** the ports and adapters architecture (ADR-0005).

**New ports or adapters:** a plugin protocol (gRPC or MCP).

**Open questions for the spec:**
- Whether demand from adopters justifies this.

**Readiness:** speculative or a large investment.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Product design (TASK-96): Lives in Settings as the adapters list, with out-of-process adapters marked (docs/design/product/SPEC.md sections 12, 14.6). No design-system additions.

Spec 126 written on the recommended answers to three decision cards (2026-12-13): MCP with a per-port contract; read ports first (checks, logs, metrics, expiry); by address, operator runs the plugin. ADR-0117.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
Implementer calls: expiry uses adapter: plugin (its discriminator); health sources use kind: plugin + port: checks|metrics; new Settings 'Adapter plugins' section; demo starts the example plugin in-process (IP_PLUGIN_EXAMPLE_PORT, refused in production); Dockerfile copies examples/*; oversized reply = Invalid.

Dispatch: tier=haiku pinned=claude-haiku-5-5 served=claude-haiku-5-5

Operator answered all three cards 2026-12-13 17:42Z as recommended (MCP per-port contract; read ports first; by address). ADR-0117 Accepted.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Out-of-process adapter plugins (spec 126, ADR-0117): MCP plugin protocol with a contract per port (JSON Schemas in docs/plugin-protocol), plugin-kit and an example plugin, adapter-plugin-mcp filling the checks, logs, metrics and expiry read ports with validation, caps and error mapping, realm plugins section, realm plugin-check, Settings Adapter plugins with Check, docs/plugins.md.
<!-- SECTION:FINAL_SUMMARY:END -->
