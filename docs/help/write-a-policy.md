---

name: write-a-policy
title: Write a policy
description: How to write a Cedar policy for tool calls: a tool's own action, its arguments, the turn's taint, pass-through tools, trying a policy log-only, and reading the audit.
kind: task
page: /settings
related: [settings, plans-and-approval, effect-classes, export-audit-spans]
---

# Write a policy

A policy is Cedar text in the file `IP_AUTHZ_POLICY_FILE` names, with `IP_AUTHZ=cedar`. Every policy
has an `@id`, so a decision and the audit can name it. A `@reason("...")` on a forbid becomes the
refusal text. The roles, the base policies and the setup steps are in `docs/authorization.md`.
This note covers what a policy can see about a tool call.

## One action per tool

Each tool has its own action, `tool:<tool name>`, for example `Action::"tool:plan_change"` or
`Action::"tool:get_vm"`. A tool's action sits inside the coarse action it falls under (`read`,
`record`, `change`, or a plan action such as `plan.propose`), so a policy can aim at either level:

```cedar
// every change, whatever the tool
@id("freeze-changes")
@reason("changes are frozen")
forbid (principal, action in Action::"change", resource);

// one tool only
@id("no-plan-change-for-agents")
forbid (principal is AgentKey, action == Action::"tool:plan_change", resource);
```

Write `action in Action::"change"`, not `action == Action::"change"`. After this change a coarse
action is a group, and `==` on it no longer matches the tools inside it. A policy that compares a
coarse action with `==` stops the start-up, naming the policy id and this page. Change `==` to `in`
(`action in [Action::"change", Action::"plan.apply"]` for a list). `==` on a tool action is fine.

The full list of tool actions is `packages/authz-cedar/policies/generated.cedarschema`. It is
generated from the tools, so a tool that is added or renamed changes it, and a policy that names a
tool that no longer exists fails the start-up check.

## The arguments of a call: `context.input`

The arguments a tool accepted are in `context.input`. Test that they are present with `has` first,
because a tool list is filtered without them:

```cedar
// No agent key reboots vm 900.
@id("no-reboot-vm-900")
@reason("vm 900 is never rebooted by an agent key")
forbid (principal is AgentKey, action == Action::"tool:plan_change", resource)
when {
  context has input &&
  context.input.action == "vm.reboot" &&
  context.input has vmid && context.input.vmid == 900
};
```

Strings and string choices are text, whole numbers are `Long`, true or false is `Bool`, lists are
sets, and nested objects are records, down to four levels. Anything else is left out: numbers with
decimals, values that may be of more than one type, and free-form maps. The generated schema lists
the left-out paths of each tool in a comment above it (for `plan_change`, `input.params`).

## The turn's taint: `context.taint`

`context.taint` is `"clean"` or `"tainted"`. Today it is always `"clean"`: the guard that marks a
turn as having read untrusted text comes later. A policy written now keeps working then:

```cedar
@id("no-writes-when-tainted")
@reason("this turn read untrusted content")
forbid (principal, action in Action::"change", resource) when { context.taint == "tainted" };
```

## Tools of other MCP servers

Tools that other MCP servers bring in through the gateway share two actions: `ext.read` and
`ext.change`, chosen by how the tool is offered. Their context has `context.server` and
`context.tool`. Their arguments are not typed, so a policy cannot read them.

```cedar
@id("no-restart-thing")
@reason("restart_thing is not callable")
forbid (principal, action == Action::"ext.change", resource)
when { context.server == "demo" && context.tool == "restart_thing" };
```

## What a tool list shows

A tool list (the assistant's, an agent key's `/mcp` list and the gateway's list) keeps only the tools
the caller may call. The list is decided without `context.input`, and with the caller treated as
holding a role over everything, so only a forbid, or a key's tier, hides a tool. A tool that is
listed can still be refused when called, for its arguments or for the scope of the role.

## Try a policy log-only first

Put `@mode("log-only")` on a policy. It then never changes a decision. Each call is also checked
with the log-only policies included, and when they would have denied a call that went ahead,
the audit gets a row `authz.would_deny` with the policy ids:

```cedar
@id("trial-no-reboots")
@mode("log-only")
forbid (principal, action == Action::"tool:plan_change", resource)
when { context has input && context.input.action == "vm.reboot" };
```

Run it for a while, read the rows (below), and when they show only what you meant to stop, remove
the annotation. A policy file that does not validate stops the start-up as before, log-only or not.

## Read the audit

Open the Audit page ([[timeline]] has the changes). Every call that a policy decided has the
decision and the ids of the policies behind it, for an allow as well as a refusal. A call that a
log-only policy would have refused has a row `authz.would_deny` beside it, with the policy ids and
the tool. In the spans ([[export-audit-spans]]) the same facts are the attributes `authz.decision`
and `authz.policy_ids`, and `authz.would_deny` is `true` on a would-deny row.

## Hints from the weekly retrospective

The weekly retrospective ([[weekly-retrospective]]) can suggest a permit for a request that was
denied again and again, with a Cedar snippet checked against the schema. It never writes a policy:
read the snippet, narrow it, and add it to your own policy file yourself, with `@mode("log-only")`
first if you want to see what it would change. A denial decided by a `forbid` is reported as
blocked by that policy, with no permit suggested, because a forbid wins over any permit.
