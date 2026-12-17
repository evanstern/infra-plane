# Feature Specification: Cedar over tool calls

**Spec:** 172 · **Card:** TASK-203 · **Created:** 2026-12-17 · **Status:** Ready
**Decision:** ADR-0133 (Proposed in this PR; amends ADR-0100 decisions 2 and 7).

**Input:** ADR-0127 policy layer; ADR-0100 and spec 113 (Cedar behind the authorization port);
TASK-201's gateway package (spec 171). Runbook `docs/design/agent-platform-build-sweep-runbook.md`.

## Outcome

Cedar decides each tool call with the tool's own action, its validated arguments and the turn's
taint. Tool lists show only what the caller may call. New policies can run log-only first. Every
decision names the policies that made it.

## Decisions (see ADR-0133 for the why)

- **D1. Generated schema.** At start, `packages/authz-cedar` builds the Cedar schema from the static
  part (`policies/schema.cedarschema`: entities, `CallContext`, the coarse actions) plus one action
  per registry operation: `"tool:<operation id>"` declared `in [Action::"<coarse>"]`, where the coarse
  action is what `actionOfOperation` returns today. Its context type is `CallContext` plus optional
  `input` (D3) and `taint: String`. A generator script writes the generated schema to
  `packages/authz-cedar/policies/generated.cedarschema` for reading; a test fails when the
  committed file is stale (like other generated files in the repo).
- **D2. Base policies use `in`.** `base.cedar` rewritten from `action == Action::"x"` to
  `action in Action::"x"` (and `[...]` lists to `in [...]`); same meaning for coarse requests,
  extended to tool actions. Start-up refuses any policy (base or `IP_AUTHZ_POLICY_FILE`) that compares
  `action ==` to a coarse group action, naming the policy id and `docs/help/` page for policies
  (the page that documents Cedar policies today; create `docs/help/write-a-policy.md` if none).
- **D3. `context.input`.** From the operation's zod input schema: `z.string`/`z.enum` → `String`,
  `z.number().int()` → `Long`, `z.boolean` → `Bool`, `z.array(x)` → `Set<x>`, `z.object` → record
  with optional attributes for optional fields, recursion depth max 4. Anything else (non-integer
  numbers, unions of different types, records with dynamic keys) is omitted; the omitted paths are
  listed per action in the generated schema file as comments. At call time the validated input is
  projected to exactly the typed attributes and passed as `context.input`.
- **D4. Which action a call uses.** `authorizeOperation` decides with `tool:<id>` and the same
  resource as today. Plan operations keep their plan actions for the gate (`plan.propose`,
  `plan.approve`, `plan.apply`, `plan.reject`): the gate's own checks are unchanged. A tool that
  proposes a plan (e.g. `plan_change`) is decided as `tool:plan_change`, which is `in
  Action::"plan.propose"`.
- **D5. Taint.** `context.taint` is `"clean"` everywhere in this card. An `AuthzContext.taint`
  field exists so TASK-202 can set it per turn.
- **D6. Pass-through tools.** Action `ext.call` declared `in [Action::"read", Action::"change"]` is
  not possible (one call, one group by effect), so two actions: `ext.read` in `read` and
  `ext.change` in `change`, chosen by the tool's offer, with context `server: String`,
  `tool: String`. The gateway package gets a `GatewayPolicyPort.decide(principal, action, context)`;
  `apps/server` adapts the core authorization service to it. The gateway decides on `tools/call`
  and filters `tools/list` (D7). With `IP_AUTHZ` = `legacy` the port allows as today.
- **D7. Filtered lists.** `/mcp` `tools/list`, the gateway's relayed `tools/list` replies, and the
  chat's tool set keep only tools allowed with `context.input` absent. Agent-key tiers still apply
  first (ADR-0100 decision 5). With `legacy` nothing is filtered beyond today.
- **D8. Log-only.** A policy annotated `@mode("log-only")` is excluded from the enforced set. Each
  decision also evaluates the full set; if the full set denies what the enforced set allows, the
  call goes ahead and an audit row `authz.would_deny` records actor, action, resource and the
  log-only policy ids; the span gets `authz.would_deny=true` and the ids. Settings › People and
  access shows log-only policies with a "log-only" badge if policies are listed there today; no new
  editor.
- **D9. Policy ids on every decision.** The audit row of each decided operation call and gateway
  call carries `authz: { decision, policyIds }`, and the OTLP span carries `authz.decision` and
  `authz.policy_ids` (ADR-0111 attribute naming). Denials keep today's refusal text.
- **D10. Docs.** The policy help page explains tool actions, `context.input` with a copy-paste
  argument policy (forbid rebooting a named VM from any agent key), `context.taint`, pass-through
  actions, log-only with an example, and how to read `would_deny` in the audit. The policy layer
  page (`docs/architecture/layers/policy.md`) "Built today" updated. ADR-0100 row in
  `docs/adr/README.md` gains "Amended by 0133"; ADR-0133 row added as Proposed.

## Success criteria

- **SC1.** A policy naming `Action::"tool:<id>"` and reading `context.input.<field>` denies exactly
  the calls it should (core + authz-cedar tests, including one through `/mcp`). (AC #1)
- **SC2.** `/mcp` `tools/list`, the gateway `tools/list` and the chat tool set omit a tool a policy
  forbids for that caller, and keep it for another. (AC #2)
- **SC3.** A log-only forbid lets the call run and writes `authz.would_deny` with its id. (AC #3)
- **SC4.** Audit rows and spans of allowed and denied calls carry the determining policy ids. (AC #4)
- **SC5.** All existing authz and spec 113 tests pass with the base policies rewritten; start-up
  refuses a `==` coarse policy with its id; the generated-schema freshness test passes.

## Out of scope

Setting taint (TASK-202), sandbox limits (TASK-207), a policy editor, typed arguments for
pass-through tools.
