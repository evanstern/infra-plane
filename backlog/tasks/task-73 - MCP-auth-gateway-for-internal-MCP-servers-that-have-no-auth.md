---
id: TASK-73
title: MCP auth gateway for internal MCP servers that have no auth
status: In Progress
assignee: []
created_date: '2026-12-11T02:42:00Z'
updated_date: '2026-12-12T05:56:43Z'
labels:
  - placeholder
  - roadmap
  - slice
milestone: m-6
dependencies: []
ordinal: 72000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** Internal MCP servers without auth are reachable only through infra-plane, which authenticates and audits every call.

**Scope (from the design research feature map):**
- MCP auth gateway (I8).

**Builds on:** the MCP server, agent keys and the audit log.

**Open questions for the spec:**
- Proxy only, or also re-export the tools under infra-plane's gate.

**Readiness:** needs a new component first.

**Placeholder.** This card holds what is known so far. When its turn comes, write the spec with Spec Kit, settle the open questions, and replace this text with the real scope and acceptance criteria. Dependencies are proposed, not operator decisions; the only decided order is backup proof next (TASK-5).
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Assistant design: add pass-through tools (MCP consumption level 3) as a registry namespace behind the gateway. (Proposed 2026-12-11, docs/design/assistant/capabilities.md.)

Product design (TASK-96): Lives in Settings as the list of MCP servers behind the gateway, with their calls on the Audit page (docs/design/product/SPEC.md sections 12, 14.5). Pass-through tools (level 3) are carded as TASK-102, which depends on this card; the operator asked that they not be forgotten.

Spec 077 (specs/077-mcp-auth-gateway). Evan 2026-12-12 05:56Z: caller auth = agent keys first, OIDC later. Proxy only; re-export is TASK-102. ADR-0070.
<!-- SECTION:NOTES:END -->
