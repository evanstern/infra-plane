---

number: 0022
title: One capability registry with four effect classes
date: 2026-12-11
status: Proposed
tags: [architecture, assistant, mcp, capabilities]
---

# ADR-0022: One capability registry with four effect classes

## Context

The chat retrieves and answers; the model never calls a tool. The MCP server registers 18
audited tools by hand, and parity with the UI is kept by a spec, not by construction. The
operator wants the assistant on every page, with tools that fit the view, and wants every tool
pluggable under ADR-0005.

`docs/design/assistant/capabilities.md` proposed one registry of typed operations, with MCP
tools, chat tools and UI actions generated from it. The operator answered the open decisions
of that proposal in the product design thread (`docs/decisions/task-96-product-ia.md`, round 2
table). This ADR turns the registry and the answers that belong to it into a decision. The
tool loop, display blocks and view profiles are ADR-0023, ADR-0024 and ADR-0025.

## Decision

1. **One registry in `packages/core` holds every typed operation over a port.** The type is
   named `Operation`, not `Capability`, because ports already use `capabilities()` for feature
   flags (ADR-0008, ADR-0015).
2. **An operation has these fields.**

   | Field             | Meaning                                                   |
   | ----------------- | --------------------------------------------------------- |
   | `id`              | Stable dotted name; the MCP tool name with underscores    |
   | `input`, `output` | zod schemas from `packages/contracts` (ADR-0021)          |
   | `effect`          | `read`, `ui`, `record` or `change`                        |
   | `requires`        | The port and the feature flag it needs                    |
   | `display`         | Default display block for the output (ADR-0024)           |
   | `evidence`        | How the output becomes a cited chunk: locator and version |
   | `audit`           | Which input fields form the audit target                  |
   | `run(ctx, input)` | The handler; receives ports and the actor, never a surface |

3. **MCP tools, chat tools and UI actions are generated from the registry.** None is
   registered by hand once its operation is in the registry.
4. **An operation whose `requires` is not met by the configured adapter is left out of every
   tool set,** for chat, MCP and the UI alike.
5. **There are four effect classes.**

   | Class    | Touches                                            | Confirmation                              |
   | -------- | -------------------------------------------------- | ----------------------------------------- |
   | `read`   | Nothing; reads through a port                      | None                                      |
   | `ui`     | The operator's current page only                   | None; runs in the browser, undo on page   |
   | `record` | infra-plane's own records (snooze, dismiss, label) | One confirm in chat, listing every record |
   | `change` | An external system                                 | Plan, approve, apply (ADR-0009)           |

6. **`record`: one confirm in chat, listing every record.** Operator, round 2 answer 1: "Go
   with you rec", which is one confirm in chat that lists every record the write touches. A
   record write needs no plan, because the record is infra-plane's own.
7. **`change` operations are plan kinds of `plan_change`, not separate tools.** In chat the
   model can call `plan_change` and never `apply_change`. Agents on MCP keep `apply_change`,
   which accepts only an approved plan id. ADR-0009 is unchanged.
8. **Approval in chat.** Operator, round 2 answer 6: "Yes, this is right". A non-destructive
   plan can be approved in the plan block in chat once its raw change has been opened. A
   destructive plan can be approved only on the plan page. Approval is the operator's own
   click; the gate, not the guard, is the enforcement point. Apply stays a separate step.
9. **Starting an agent run keeps its own "starts a run" mark for now, and its effect class is
   deferred.** Operator, round 2 answer 7: "As drawn for now"; the operator evaluates it live.
   This settles SPEC Q1 as an explicit deferral. Interim rule: the operation is neither
   `record` nor `change` in the registry. It is marked `starts-run`, always asks first in
   chat, and is audited like a `change`. A later ADR sets its class once the operator has seen
   it live.
10. **A suggestion carries the strongest effect its turn will have,** in the order `read`,
    `ui`, `record`, `change`. The same mark rule applies to a chip, a "Tools here" row and a
    tool row (SPEC 11.7).
11. **New ports allow several adapters and several instances.** Operator, round 2 answer 3:
    the NAS adapter is in-process and read-only, behind a Storage port, and the port must
    allow several adapters and instances. The Storage port is named for what infra-plane
    needs, not for a product (ADR-0005). The adapter parses every response with zod and uses a
    dedicated low-privilege account.
12. **MCP is served by walking the registry,** with today's audit wrapper. The 18
    hand-registered tools keep their names and their output. An agent key carries a tool set,
    the same object a view profile uses (ADR-0025).
13. **External MCP servers are consumed at three levels.**

    | Level | The server acts as                        | Trust                                                  |
    | ----- | ----------------------------------------- | ------------------------------------------------------ |
    | 1     | A context source (`search`, `fetch`)      | Cited and validated like any source (ADR-0015)         |
    | 2     | The backend of a typed port               | As an in-process adapter; results parsed with zod      |
    | 3     | Pass-through tools, `ext.<server>.<tool>` | Low: untrusted output; `change` unless set to `read`   |

14. **Level 3 waits for the MCP auth gateway (TASK-73).** Operator, round 2 answer 5: after
    the auth gateway, and "Make sure that we update plans accordingly and don't forget it".
    It is carded as TASK-102, which depends on TASK-73. A server's own `readOnlyHint` is not
    believed. Pass-through results render as a table or text only (ADR-0024).

## Consequences

- UI, chat and MCP cannot drift apart: a new operation reaches all three from one definition.
- The MCP app's hand registration is replaced by a walk of the registry. The 18 existing
  tools need a test that their names and outputs are unchanged.
- Each operation must declare `evidence` and `audit`, which is more work per operation and
  makes audit and citation uniform.
- A model, a port or a flag that is missing removes tools instead of failing a call.
- The class of starting an agent run stays open, so the interim `starts-run` mark is code the
  operator may later replace.
- Level 3 pass-through is not built until TASK-102; levels 1 and 2 need no new trust rule.
- Open for the operator: the interim rule for `starts-run` (item 9) is this ADR's wording of
  "as drawn for now"; the operator may prefer a different interim class.
- Open for the operator: the `starts-run` operation is "audited like a `change`" in item 9;
  the sources do not say how it is audited today.

## References

- ADR-0005 (ports and adapters), ADR-0006 (LLM port), ADR-0008 (agent runtime port),
  ADR-0009 (gate writes at the tool), ADR-0010 (citations), ADR-0015 (context source port),
  ADR-0018 (chat client), ADR-0021 (contracts).
- `docs/design/assistant/capabilities.md`: the proposal.
- `docs/decisions/task-96-product-ia.md`: the operator's answers 1, 3, 5, 6 and 7.
- `docs/design/product/SPEC.md` sections 8.2, 10, 11.7 and 17 (Q1, Q2).
