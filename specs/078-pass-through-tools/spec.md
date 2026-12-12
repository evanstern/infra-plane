# Feature Specification: Pass-through MCP tools behind the gateway

**Feature Branch**: `claude/project-thread-7hqide` (task TASK-102)

**Created**: 2026-12-12

**Status**: Draft

**Input**: TASK-102, wave 3 lane D. Outcome: a tool of an external MCP server can be offered to
the assistant and to agents as `ext.<server>.<tool>`, only through the auth gateway, audited,
and treated as untrusted. It builds on:

- TASK-73 (spec 077, ADR-0070): the gateway, `McpUpstreamPort`, the `mcp-upstream` record and
  its tool policy, per-key `upstreams`, gateway audit entries;
- the operation registry, effect classes and tool sets (ADR-0022, spec 037);
- plans and approval (ADR-0009), display blocks (ADR-0024);
- `docs/design/assistant/capabilities.md` (MCP consumption level 3) and
  `docs/design/product/SPEC.md` §12, §14.5 ("Tools here" lists pass-through tools with their
  server name).

## Operator answers

- **Level 3 comes after the gateway** and is carded so it is not forgotten (operator decision
  5, 2026-12-11).
- **A server's own `readOnlyHint` is not believed** (capabilities.md). Each pass-through tool is
  a `change` (plan and approve) unless the operator configures it as `read`.
- **Gateway default policy is named tools only** (TASK-73 decision card, 2026-12-12; the
  gateway exposes no tool until the operator names it in `allowTools`).

No open questions remain for this card: the card's scope settles them.

## Decisions this spec makes

- **D1. Namespace.** Pass-through tools register as operations named `ext.<server>.<tool>`
  (MCP tool name `ext_<server>_<tool>`, since MCP names cannot hold dots; the display name keeps
  the dotted form). They live in a separate registry namespace, built per request from the
  gateway's upstreams; core operations are never shadowed.
- **D2. Which tools exist.** A tool is offered only when all hold: the upstream is enabled; the
  gateway policy allows the tool (TASK-73 D5); the operator has turned on "Offer to the
  assistant" for the tool in Settings → MCP servers (off by default). Each offered tool carries
  an effect class the operator sets: `change` (default) or `read`.
- **D3. Who sees them.** The in-app assistant sees offered tools in its tool loop. An agent key
  sees `ext.*` tools on `/mcp` only when its `upstreams` list names the server (TASK-73 D4) and
  its tool set includes the `ext` namespace (a new tool-set entry `ext:*` or `ext:<server>`).
  The default agent tool set does not include `ext:*`. With no gateway configured, no `ext`
  tool appears anywhere.
- **D4. Calls always go through the gateway relay.** An `ext` call uses the same relay code as
  `/mcp/gateway/:upstream` (in-process, not over HTTP), so policy, method checks and audit are
  identical. The audit entry also names the surface (`assistant` or `mcp`) and the operation
  name.
- **D5. Change tools make a plan.** A `change` tool call produces a plan of kind
  `ext.call` (new gate family `ext`, plan action `ext.call`) holding server, tool and arguments,
  shown as a JSON diff-free preview. It runs only after approval, through the relay. No inverse
  is declared; the plan says "cannot be undone by infra-plane". Risk: unguarded (no snapshot).
- **D6. Results are untrusted.** A pass-through result renders only as a `table` (when the
  result is a JSON array of flat objects, up to 200 rows) or as `text` (otherwise, truncated to
  32 KB with a notice). It never renders HTML, markdown links that auto-fetch, or display
  blocks of other kinds. The result is wrapped as untrusted data for the model (the existing
  untrusted-content wrapper), and nothing in it can add, remove or call a tool: the tool set for
  a turn is fixed at the start of the turn.
- **D7. Input schema.** The tool's `inputSchema` from the upstream is passed through after
  validation: it must be a JSON Schema object of type `object`; otherwise the tool is not
  offered and Settings shows why. Arguments are validated against it before relay.
- **D8. Settings.** In Settings → MCP servers, each allowed tool gets "Offer to the assistant"
  (on/off) and "Effect" (`change`/`read`, with a warning that `read` skips approval). The
  per-upstream record gains `offered: [{tool, effect}]`. "Tools here" in the assistant panel
  lists offered tools grouped under their server name.
- **D9. Errors.** New codes: `ext.not_offered`, `ext.schema_invalid`, `ext.arguments_invalid`.
  Gateway codes (TASK-73 D8) pass through unchanged.
- **D10. Demo and tests.** The fake upstream's `echo` and `stats` are offered as `read` and
  `restart_thing` as `change` in the demo config. e2e covers: the assistant calls
  `ext.demo.stats` and gets a table; asking for `restart_thing` produces a plan that runs only
  after approval; a result containing text that looks like a tool call changes nothing.
- **D11. ADR.** ADR-0071 records D1, D2, D5 and D6.

## User Scenarios & Testing

### User Story 1: The assistant uses a read pass-through tool (P1)

**Acceptance**

1. Given `stats` offered as `read`, when the operator asks the assistant for the demo server's
   stats, then the assistant calls `ext.demo.stats`, the result shows as a table, and the
   audit log has a gateway entry with surface `assistant`, server `demo`, tool `stats`.
2. "Tools here" lists `ext.demo.stats` under the server name `demo`.

### User Story 2: A change pass-through tool needs approval (P1)

**Acceptance**

1. Given `restart_thing` offered as `change`, when the assistant decides to call it, then a
   plan appears and the upstream sees no call until the operator approves.
2. After approval the call runs once through the gateway and the plan records the outcome.

### User Story 3: An agent on /mcp (P2)

**Acceptance**

1. A key whose tool set has `ext:demo` and whose `upstreams` lists `demo` sees the offered
   `ext_demo_*` tools in `tools/list`; a key without either sees none.
2. A `change` tool called by an agent produces a plan (agents never approve).

### Edge cases

- The upstream drops a tool that was offered: it disappears from the next turn's tool set;
  Settings shows it as "missing upstream".
- A result is a JSON string that contains `{"tool": "..."}`: rendered as text, no effect.
- The gateway policy later blocks an offered tool: it is no longer offered (D2 is an AND).

## Requirements

- **FR-1** A pass-through tool is callable only through the gateway relay, and every call is in
  the audit log with the server, the tool and the actor.
- **FR-2** A pass-through tool not configured as `read` produces a plan and never runs without
  approval.
- **FR-3** A pass-through result renders as a table or text and cannot add, remove or call a
  tool by its content.
- **FR-4** With no gateway configured, no `ext` tool appears in any tool set.
- **FR-5** `docs/mcp-gateway.md` gains a "Pass-through tools" section (offering, effects, agent
  tool sets, what renders).

## Success Criteria

- The four acceptance criteria on TASK-102 are proven by tests (unit, server and e2e).

## Assumptions

- Upstream tool output is JSON or text content blocks; image and audio blocks are dropped with a
  notice.
- Live use against Evan's real MCP servers needs his go-ahead (W3-OC-3).
