---

number: 0100
title: Authorization behind a port, Cedar embedded first, roles scoped to resources
date: 2026-12-12
status: Accepted
tags: [architecture, security, authorization, ports]
---

# ADR-0100: Authorization behind a port, Cedar embedded first, roles scoped to resources

## Context

Today one class of person exists: an operator, admitted by `IP_OIDC_OPERATOR_GROUP` or
`IP_OIDC_OPERATOR_SUBJECTS` (ADR-0013), who may do everything. Agents act through agent keys whose
tool sets (spec 077) limit which tools they see. Writes are gated at the tool (ADR-0009) and every
operation carries an effect class (ADR-0022). TASK-71 asks for more than one person and for one
decision point that says who or what may run which action on which resource, for people and
agents alike.

The operator chose, by decision cards on 2026-12-12 (W4-OC-2):

- the policy engine: **Cedar, embedded**;
- the role model: **roles scoped to resources**;
- plan approval: **owner and operators**, and the proposer of a destructive plan cannot approve it
  while another person could (the second-person rule holds only while a second person exists).

His standing rules apply: every integration is a port with adapters, configurable in the app and
by configuration, documented well enough for an AI-guided setup.

## Decision

1. **An authorization port.** `AuthorizationPort.decide(request)` takes a principal, an action, a
   resource and a context, and returns `allow` or `deny` with the ids of the policies that decided
   and a short reason. Adapters: `cedar` (first real one), `legacy` (today's rule: every operator
   may do everything; the default when unconfigured, so no deployment changes on upgrade) and a
   `fake` for tests. `IP_AUTHZ` selects one. Another engine (OpenFGA, Casbin) is a later adapter.
2. **Cedar runs in process.** The `cedar` adapter evaluates with the Cedar WASM build. A Cedar
   schema in the repo names the entity types (`User`, `Group`, `AgentKey`, `Role`, `Resource`) and
   the actions. infra-plane ships a base policy set that expresses the role model; a deployment may
   add policies from `IP_AUTHZ_POLICY_FILE`. Policies are validated against the schema at start-up,
   and a policy that does not validate refuses start-up with its id and the error.
3. **Principals.** A person is an OIDC subject with its groups. An agent key is a principal of its
   own. `system` (the scheduler) keeps its present rights: it may plan, never approve.
4. **Roles scoped to resources.** Three roles: `owner` (everything, including Settings and access),
   `operator` (read, propose, approve and apply within scope), `viewer` (read within scope). A role
   binding gives one role to a subject, a group or an agent key, over a scope. A scope is `all` or a
   list of entity keys (`node:`, `vm:`, `stack:`, `service:`, `share:`, ...); a scope on a node or a
   stack covers what the inventory places under it. Bindings are records edited in Settings › People
   and access; a bindings file can seed them.
5. **Agents keep tool tiers.** An agent key's role binding is capped by its tier: `read-only` (read
   effect only), `reversible` (also record and reversible change effects), `destructive` (any).
   The tier is checked server-side on every call, whatever tools the key lists.
6. **Approval.** Owners approve any plan. Operators approve plans whose target is in scope. The
   person who proposed a destructive plan (destructive hint, or risky per ADR-0041) cannot approve
   it while another person could: another owner, or an operator whose scope covers the plan's
   target. When no one else holds either, the proposer may approve it themselves; the approval is
   recorded on the plan and audited with `selfApproved: true` and the reason "no other approver",
   and the plan page says so. The service counts the other eligible approvers and passes the count
   to the engine as `context.otherApprovers`. A group binding counts as one eligible approver
   without counting its members (they are not enumerable), so a group binding that covers the
   plan means a second person is assumed. A plan proposed by an agent or by the scheduler is
   approved by a person as before.
7. **One enforcement point per surface.** Every operation call (API, MCP, chat, runbook) asks the
   port before it runs, with the entity named in its input as the resource when there is one. The
   gate asks it for plan, approve, reject and apply. Lists of entities (estate tree, inventory,
   Timeline, audit) are filtered to the caller's scope. Settings is owner-only.
8. **No lock-out.** Switching to `cedar` seeds an owner binding for every subject and group named
   in `IP_OIDC_OPERATOR_SUBJECTS` / `IP_OIDC_OPERATOR_GROUP`. The last owner binding cannot be
   removed. Sign-in admits everyone who has any binding, plus the operator settings.
9. **Every denial is audited** with the deciding policy ids, and a refusal says which role or scope
   was missing without naming other people's bindings.

## Consequences

- One rule set covers people and agents; adding a rule is a policy, not code.
- The legacy adapter keeps current deployments working unchanged until the operator turns `cedar`
  on.
- List filtering touches many read paths; it is the bulk of the work and the riskiest part to get
  complete. Tests cover each list.
- Secrets for actions are a separate decision (TASK-72, ADR-0101).
