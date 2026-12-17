---

number: 0133
title: Cedar decides each tool call, with its arguments, taint and a log-only mode
date: 2026-12-17
status: Accepted
tags: [security, policy, authorization, mcp, gateway]
---

# ADR-0133: Cedar decides each tool call, with its arguments, taint and a log-only mode

Amends decisions 2 and 7 of ADR-0100 (the Cedar schema's actions, and what one enforcement point
asks). Every other decision of ADR-0100 stands. Implements the policy layer of ADR-0127.

## Context

ADR-0100 gives Cedar eight coarse actions (`read`, `record`, `change`, the plan actions,
`settings.manage`). A policy can say "operators may change things under node A" but not "nobody may
reboot vm-104 from chat", "agents may read logs but not this tool", or "no write while the turn is
tainted". It cannot see a tool's arguments, and tool lists show tools a caller will then be refused.
New policies go live at once, so a mistake blocks work before anyone sees what it would deny.

## Decision

1. **One action per tool, inside its coarse action.** The Cedar schema is generated at start from
   the operation registry: each operation `<id>` gets an action `tool:<id>` that is a member of its
   coarse action group (`read`, `record`, `change` or a plan action, as ADR-0100 maps it today).
   A tool call is decided with its own action. The base policy set uses `action in Action::"..."`,
   which matches the group and every tool in it, so its meaning is unchanged.
2. **Policies written with `==` on a coarse action are refused at start.** After this change such a
   policy would silently stop matching tool calls. Start-up fails naming the policy id and the doc
   page, instead of letting the meaning change.
3. **Validated input as `context.input`.** The tool's input, after its zod schema accepted it, is
   passed as `context.input`, typed in the generated schema from that zod schema (strings, integers,
   booleans, string enums, lists and nested objects; any other field is left out and the doc page
   for the action says so). Input is optional in the schema, so a policy tests it with `has`.
4. **Taint as context.** `context.taint` is `"clean"` or `"tainted"` (ADR-0127 decision 6). Until the
   guard port (TASK-202) sets it, it is always `"clean"`.
5. **Pass-through tools are one action.** Tools of MCP servers behind the gateway change without a
   restart, so they share the action `ext.call` (in `read` or `change` by their offer) with
   `context.server` and `context.tool`; their arguments are not typed for Cedar. The gateway asks the
   same policy set through a port of its own; the app wires it to the authorization service.
6. **Lists show what may be called.** `tools/list` on `/mcp`, the gateway's `tools/list`, and the
   chat's tool set keep only tools whose action is allowed for the caller with `context.input`
   absent. A tool that is listed can still be refused at call time by its arguments.
7. **Log-only policies.** A policy annotated `@mode("log-only")` never changes a decision. Each
   request is also evaluated with the log-only policies included; when that would deny what the
   enforced set allows, a `would-deny` row is audited with the policy ids, and the span says so.
8. **Every decision names its policies.** The ids of the determining policies go on the audit row
   and the span of every decided call, allows as well as denies.

## Consequences

- The generated schema changes whenever an operation is added; a deployment's policies are validated
  against it at every start, so a renamed tool fails loudly.
- Deployments with their own `==` policies must rewrite them as `in` before upgrading.
- Argument policies on pass-through tools wait for a typed catalog; `context.tool` covers names now.
- `context.taint` gives TASK-202 and the sandbox (TASK-207) a place to tighten policy without code.

## References

ADR-0100, ADR-0127, spec 113 (Cedar), spec 172 (this change), TASK-203.
