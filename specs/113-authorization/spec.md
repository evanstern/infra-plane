# Feature Specification: Multi-user authorization with a policy engine

**Feature branch:** `task-71-local` · **Card:** TASK-71 · **Spec:** 113 · **ADR:** 0100
**Status:** Draft. Builds on ADR-0009 (gate at the tool), ADR-0013 (OIDC sign-in), ADR-0022
(effect classes), ADR-0041 (risky actions), spec 077 (agent keys and tool sets).

## Context

See ADR-0100. Operator picks (decision cards 2026-12-12): Cedar embedded; roles scoped to
resources; owner and operators approve plans, and the proposer of a destructive plan cannot
approve it.

## Design decisions

- **D1. Port.** `packages/core/src/ports/authorization.ts`: `decide({ principal, action, resource,
  context }) -> { decision: "allow" | "deny", policyIds: string[], reason: string }`,
  `validate()` (start-up check), `capabilities()`. Contract suite shared by every adapter.
- **D2. Adapters.** `packages/authz-cedar` (Cedar WASM, `@cedar-policy/cedar-wasm` nodejs build),
  `legacy` (in core: operator = allow all, agent = its tool set as today, anonymous = deny) and
  `fake` (tests). `IP_AUTHZ` = `cedar` | `legacy` (default legacy). `IP_AUTHZ_POLICY_FILE` adds
  deployment policies to the shipped base set. `IP_AUTHZ_BINDINGS_FILE` seeds bindings.
- **D3. Schema and base policies.** `packages/authz-cedar/policies/schema.cedarschema` and
  `base.cedar`: entity types `User`, `Group`, `AgentKey`, `Role`, `Resource` (with `parent`
  for the inventory tree); actions `read`, `record`, `change`, `plan.propose`, `plan.approve`,
  `plan.apply`, `plan.reject`, `settings.manage`. Base policies express D5-D8. Start-up refuses a
  policy that fails validation, naming the policy id.
- **D4. Principals.** `User` = OIDC subject + issuer, member of `Group`s from the groups claim.
  `AgentKey` = key id. `system` is not a Cedar principal: it may propose, never approve (unchanged).
- **D5. Roles and bindings.** Record type `authz-binding`: `{ id, principal: { kind: "user" |
  "group" | "agent", id }, role: "owner" | "operator" | "viewer", scope: "all" | EntityKey[] ,
  createdBy, createdAt }`. A scope entity covers its descendants in the inventory tree (node → VMs
  → stacks → services; instance → shares). Effective rights are the union of a principal's bindings
  (and its groups').
- **D6. Role rights.** owner: every action on every resource, Settings. operator: `read`, `record`,
  `change`, `plan.*` within scope. viewer: `read` within scope. No one but an owner may manage
  bindings, agent keys or any Settings page.
- **D7. Agent tiers.** Agent keys gain `tier`: `read-only` | `reversible` | `destructive`
  (default `read-only` for new keys; existing keys migrate to the tier that keeps what their tool
  set allows today). Tier caps effect class: read-only → read; reversible → read, record, and
  change operations that declare an inverse; destructive → any. An agent's binding gives scope; the
  tier caps actions. The tool set still limits which tools it sees.
- **D8. Approval.** `plan.approve` allowed for owners, and for operators when the plan's target is
  in scope. Denied when the plan is destructive (destructive hint or risky, ADR-0041), the approver
  is the person who proposed it, and another eligible approver exists: another person who is an
  owner, or an operator with the target in scope (a group binding that covers it counts as one,
  since group members cannot be listed). The service computes the count and passes it as
  `context.otherApprovers`. When none exists, the proposer may approve it themselves: the approval
  is recorded on the plan and audited with `selfApproved: true` and reason "no other approver", and
  the plan page says "You are the only approver for this plan; your approval is recorded as a
  self-approval." Otherwise the plan page says why Approve is unavailable.
- **D9. Enforcement points.** (a) `invokeOperation` asks before running any operation, resource =
  the entity key found in the input (`vmid`, `entity`, `node`, ...; an operation without one uses
  resource `estate`). (b) The gate asks on propose, approve, reject, apply. (c) List reads filter
  by scope: estate tree, inventory, Inbox, Timeline, audit log, search results, runbook runs, agent
  runs (by target). (d) Settings routes require `settings.manage`. (e) MCP tools/list hides tools an
  agent's tier forbids.
- **D10. Sign-in.** A person may sign in when they match the operator settings (as today) or have
  any binding (by subject or group). Others get the existing "not allowed" page.
- **D11. No lock-out.** On first start with `cedar`, owner bindings are seeded for each entry of
  `IP_OIDC_OPERATOR_SUBJECTS` and `IP_OIDC_OPERATOR_GROUP` if no owner binding exists. Removing or
  downgrading the last owner binding is refused (`authz.last_owner`).
- **D12. Settings › People and access.** Lists bindings (principal, role, scope), adds, edits and
  removes them (owner only, with preview and audit), and shows the engine (`legacy` or `cedar`), the
  policy files in use, and a "check access" form: pick a principal, an action and a resource, see
  the decision and the deciding policies. Agent keys page shows and edits tier.
- **D13. Errors and audit.** New registry codes `authz.denied` (403) and `authz.last_owner` (409).
  Every denial is audited (`authz.denied`) with principal, action, resource and policy ids. A
  refusal message names the missing role or scope, never other people's bindings.
- **D14. Demo.** The demo runs `cedar` with three people from the fake issuer: the existing
  operator as owner, `viewer@example.internal` as viewer on all, and `media@example.internal` as
  operator scoped to one demo stack. The fake issuer can sign in as each (it already takes a user).
- **D15. Docs.** `docs/authorization.md`: model, roles, scopes, tiers, approval rule, the schema and
  base policies, how to add a policy, a worked household example, and a setup checklist an AI
  setup flow can follow. `docs/deploy.md` rows for `IP_AUTHZ`, `IP_AUTHZ_POLICY_FILE`,
  `IP_AUTHZ_BINDINGS_FILE`.

## Success criteria

- **SC1** With `IP_AUTHZ` unset, behaviour is unchanged: existing tests pass without edits beyond
  wiring.
- **SC2** With `cedar`, a viewer can read in-scope entities and is denied every record/change
  operation and plan action, on API, MCP and chat.
- **SC3** A scoped operator sees only in-scope entities in the estate tree, inventory, Inbox,
  Timeline, audit and search, and can propose/approve/apply only in scope.
- **SC4** The proposer of a destructive plan cannot approve it while another owner or in-scope
  operator exists; that person can. With no other approver, the proposer may approve it and the
  approval is flagged as a self-approval in the plan and the audit log. A non-destructive plan can
  be self-approved by an operator.
- **SC5** Agent tiers cap effect classes server-side even when the tool set lists a tool; MCP
  tools/list hides forbidden tools.
- **SC6** Start-up refuses an invalid policy file with the policy id; seeds owner bindings; refuses
  removing the last owner.
- **SC7** Settings › People and access edits bindings and the check-access form shows the deciding
  policies; non-owners get 403 on Settings.
- **SC8** Denials are audited with policy ids; refusals do not leak bindings.
- **SC9** e2e: sign in as the demo viewer and the scoped operator and walk SC2-SC4; existing walks
  pass as the owner.
