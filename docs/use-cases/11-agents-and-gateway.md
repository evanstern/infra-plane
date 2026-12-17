# K. Agents and the gateway

Machine actors reach infra-plane through MCP with an agent key. They read, propose and open draft
pull requests; they never approve. These scenes are driven from an MCP client, not the browser
(`pnpm demo:mcp` in the demo).

## UC-K01 An agent reads the estate

Actors: Agent; Agent key
Scenes:

- **S1 Read (main).** The agent connects to `/mcp` with its key, lists tools, calls `get_vm` for
  9001; the answer comes back; the audit row names the key.
- **S2 No key or revoked key (failure).** Refused; audited.
- **S3 Out of tier.** A read-only key calling a plan tool is refused.

Grounding: ADR-0008, ADR-0009; e2e `mcp-gateway.spec.ts`.

## UC-K02 An agent proposes a plan

Actors: Agent; Owner
Scenes:

- **S1 Propose (main).** The agent calls a plan tool; a pending plan appears with the agent as
  proposer; the Inbox shows it.
- **S2 Agent tries to approve (failure).** Refused, whatever the key's tier; audited.
- **S3 Runbook host command.** Only an operator's run can propose a `host.command` plan; an agent's
  attempt is refused.

## UC-K03 An agent uses tools behind the gateway

Actors: Agent; MCP upstream
Scenes:

- **S1 Relay (main).** The agent calls `/mcp/gateway/demo`; tools are listed as `<server>__<tool>`;
  a call relays to the upstream; audited.
- **S2 Bundle.** At `/mcp/gateway/bundle/<name>` only the bundle's tools are listed; a call outside
  it is refused with `gateway.not_in_bundle`.
- **S3 Tool search.** `gateway__search_tools` returns matching tools the key may call; the audit
  records the question's length only.
- **S4 Rate limited (failure).** Over the limit: "too many calls" with a wait; audit `rate_limited`.
- **S5 Upstream slow or down (failure).** The call times out or fails and says so.
- **S6 Pass-through tools in the assistant.** Gateway tools appear in "Tools here" with their effect
  class.

Grounding: `docs/mcp-gateway.md`, `docs/help/tool-bundles.md`; e2e `mcp-gateway.spec.ts`,
`pass-through-tools.spec.ts`.

## UC-K04 A policy shapes what can be done

Actors: Owner (writes it); Agent, Assistant (are refused)
Scenes:

- **S1 Forbid (main).** A Cedar policy `forbid` on `tool:plan_change` for agent keys; the agent's
  call is refused with the policy's `@reason`; the decision names the policy `@id`.
- **S2 Tainted turn.** A policy on `context.taint == "tainted"` stops a tainted turn proposing.
- **S3 Log-only.** A policy tried log-only records what it would have refused and refuses nothing.
- **S4 Bad policy (failure).** `==` on a coarse action stops start-up naming the policy and the doc.

Grounding: `docs/help/write-a-policy.md`, `docs/authorization.md`.

## UC-K05 An agent calls with delegated identity

Actors: Agent; Owner; Identity provider; MCP upstream
Scenes:

- **S1 Delegated token (main).** For a server set to delegate, the upstream receives a short-lived
  token naming the operator and the agent.
- **S2 Cannot mint (failure).** The call fails; never falls back to the shared credential.
- **S3 Sign in again.** The Inbox says an operator must sign in again; after they do it clears.

Grounding: `docs/help/delegation.md`.
