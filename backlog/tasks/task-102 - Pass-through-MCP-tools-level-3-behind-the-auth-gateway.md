---
id: TASK-102
title: Pass-through MCP tools (level 3) behind the auth gateway
status: Done
assignee: []
created_date: '2026-12-11T19:44:33Z'
updated_date: '2026-12-12T12:46:44Z'
labels:
  - roadmap
  - assistant
milestone: m-6
dependencies:
  - TASK-73
  - TASK-90
references:
  - docs/design/assistant/capabilities.md
  - docs/decisions/task-96-product-ia.md
  - docs/design/product/SPEC.md
ordinal: 101000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
**Outcome.** A tool of an external MCP server can be offered to the assistant and to agents as ext.<server>.<tool>, only through the auth gateway, audited, and treated as untrusted.

**Scope.** MCP consumption level 3 of docs/design/assistant/capabilities.md: a registry namespace for pass-through tools; each tool is a change (it goes through plan and approve) unless the operator configures it as read; a server's own readOnlyHint is not believed; results are untrusted data and render as a table or text only; no pass-through result can change the tool set mid-turn; the tools show in the panel's tools list with their server name. Decided by the operator on 2026-12-11: after the auth gateway, and carded so that it is not forgotten.

**Proposal.** Scope comes from docs/design/product/SPEC.md (2026-12-11), written against docs/decisions/task-96-product-ia.md. Write the spec with Spec Kit when its turn comes. Dependencies are proposed, not operator decisions.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A pass-through tool is callable only through the gateway, and every call is in the audit log with the server, the tool and the actor
- [x] #2 A pass-through tool not configured as read produces a plan and never runs without approval
- [x] #3 A pass-through result renders as a table or text and cannot add, remove or call a tool by its content
- [x] #4 With no gateway configured, no ext tool appears in any tool set
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Spec 078 plan.md/tasks.md T001-T012: contracts, gateway ext catalog and callExt, ext gate family, per-request ext operations, surfaces (/mcp per key, assistant, Settings), demo config and e2e, docs, ADR-0071.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Spec 078 (specs/078-pass-through-tools). No open questions: card scope + capabilities.md + TASK-73 default-policy card settle them. ADR-0071.

Built per specs/078-pass-through-tools; deviations in deviations.md. Check green (303 tasks), full e2e 202 passed on the native demo stack after merging main. Screenshots in /mnt/project-files/lane-d-passthrough/.

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5

Dispatch: tier=sonnet pinned=claude-sonnet-5-5 served=claude-sonnet-5-5
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Pass-through tools ext.<server>.<tool>: operator-offered per tool with an effect, called only through the in-process gateway relay with surface and operation in the audit entry, change tools make an ext.call plan (no inverse, unguarded), results render as table or text and are wrapped untrusted, the tool set is fixed per turn, keys need ext:* or ext:<server> plus the server in upstreams, and no gateway means no ext tool. Tests: unit, server, web, e2e (user stories 1-3 and injection).
<!-- SECTION:FINAL_SUMMARY:END -->
