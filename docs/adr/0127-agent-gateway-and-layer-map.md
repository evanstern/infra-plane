---

number: 0127
title: An agent gateway beside the core, mapped to eleven agent-platform layers and reached in three stages
date: 2026-12-16
status: Proposed
tags: [architecture, mcp, security, ports, gateway, evals]
---

# ADR-0127: An agent gateway beside the core, mapped to eleven agent-platform layers and reached in three stages

Sets a target for ADR-0012 decision 2 (one process) without superseding it yet: the split is
stage 3 below, and that stage supersedes it. Builds on ADR-0070, ADR-0071, ADR-0100 and ADR-0101.

## Context

A reference architecture for hosted agent platforms splits the work into eleven layers: agent
runtime, model access, tool gateway, policy, identity, human approval, knowledge, memory,
observability, evaluation and governance. The public example of that map is built almost entirely
from one cloud vendor's managed services. Infra-plane already covers most of the layers with its
own ports, and it was designed without the map, so the seams don't line up with it everywhere.

Comparing the two (design thread, 2026-12-16):

| Layer          | Infra-plane today                                                                 | State   |
| -------------- | --------------------------------------------------------------------------------- | ------- |
| Agent runtime  | Core chat tool loop (ADR-0023); agent-runtime port (ADR-0008, ADR-0072)           | Partial |
| Model access   | Provider port with roles and local-only mode (ADR-0006); no guard                 | Partial |
| Tool gateway   | MCP auth gateway and pass-through tools (ADR-0070, ADR-0071), plugins (ADR-0117)  | Partial |
| Policy         | Cedar behind the authorization port (ADR-0100); coarse actions, no tool arguments | Partial |
| Identity       | OIDC sign-in, agent keys (ADR-0013), credential broker (ADR-0101); no delegation  | Partial |
| Human approval | Plan, approve, apply (ADR-0009), group approvers (ADR-0102)                       | Built   |
| Knowledge      | Sources queried in place (ADR-0015), citations and provenance (ADR-0010, 0050)    | Partial |
| Memory         | Confirmed capture of lessons (ADR-0051); no memory port                           | Missing |
| Observability  | OTLP audit spans (ADR-0111)                                                       | Built   |
| Evaluation     | Answer evals (spec 068), judge calibration (spec 122); no task or injection evals | Partial |
| Governance     | Hash-chained audit, decision records                                              | Built   |

The goals for the redesign are clearer seams and areas of responsibility, easier refactoring
later, practice with these patterns, and making infra-plane easier for other people to adopt.
The standing rule holds: no vendor or runtime is assumed, so each layer is a port with several
adapters, a fake, and a documentation page per adapter.

Three paths were compared: fill the gaps as ports inside one process (A); split the gateway
layers into their own deployable (B); assemble existing open-source products (C). The operator
chose B, reached in stages, with C's products only as adapters (2026-12-16).

## Decision

1. **Target: a gateway beside the core.** The tool-gateway layers move into a gateway that can
   run as its own deployable. The gateway owns: caller authentication, the guard, policy on tool
   calls, tool search and bundles, request and response hooks, rate limits, delegation of the
   caller's identity, the upstream registry, and its own audit chain. The core keeps: plans,
   approvals, records, the Inbox, knowledge and memory, the UI and the chat experience.
   Infra-plane's own MCP server becomes one upstream of the gateway, and the core's chat loop
   calls tools through the gateway like any other agent.
2. **Responsibility map.** Each layer has one owner and named ports:

   | Layer          | Owner             | Ports                                                                   |
   | -------------- | ----------------- | ----------------------------------------------------------------------- |
   | Agent runtime  | Core              | agent-runtime (ADR-0008); new **sandbox** port                          |
   | Model access   | Core              | LLM provider (ADR-0006); new **guard** port, also called by the gateway |
   | Tool gateway   | Gateway           | caller auth, upstream (ADR-0070); tool search; hooks                    |
   | Policy         | Gateway and core  | authorization (ADR-0100), one policy set, evaluated where the call is   |
   | Identity       | Gateway           | caller auth; new **delegation** port; credential broker (ADR-0101)      |
   | Human approval | Core              | plan gate (ADR-0009); notifier (ADR-0030)                               |
   | Knowledge      | Knowledge engines | context-source (ADR-0015); parsing and indexes live in the engines      |
   | Memory         | Core              | new **memory** port, read through the context-source port               |
   | Observability  | Both              | OTLP spans (ADR-0111), linked by trace id across the two                |
   | Evaluation     | Core              | eval harness (spec 068) extended with task and injection cases          |
   | Governance     | Both              | one hash-chained audit chain each, linked by trace id                   |

3. **The import rule.** Code in `packages/gateway` imports only `packages/contracts` and its own
   port packages, never core domain code. CI checks the rule. This is what keeps stage 3 a
   deployment change and not a rewrite.
4. **Three stages.**
   - **Stage 1.** This ADR, the responsibility map in the docs, and the eval cards (task cases,
     injection rate, multi-turn, judge rates), so every later change is measured.
   - **Stage 2.** `packages/gateway`, still mounted in today's process. One image gains a role
     setting, `IP_ROLE` = `all` (default), `app` or `gateway`, so the two halves can already run
     as two containers. The new layers are built there.
   - **Stage 3.** When the first agent outside infra-plane uses the gateway as its front door,
     the gateway runs as its own container and infra-plane registers as an upstream. That
     change supersedes ADR-0012 decision 2.
5. **Off-the-shelf products come in only as adapters.** An MCP gateway product, an identity
   provider, a trace store, a memory service or a guardrail model may each sit behind one port.
   None of them becomes the architecture.
6. **The guard only raises the bar.** The guard port screens user input, tool results, model
   output and proposed memory or knowledge. Its verdicts are pass, flag or block. A flag or block
   raises the turn's taint, taint never falls within a turn, and a tainted turn's writes always
   need a person's full approval. No component that reads untrusted text grants a permission:
   the guarantees stay in deterministic code (operation registry, input schemas, policy, plan
   gate).
7. **Degraded mode.** When the gateway is unreachable, the chat still answers from knowledge
   sources and says that tools are unavailable. Nothing is retried as a write.
8. **Both MCP protocol eras.** The server and the gateway serve the 2025 protocol and the
   2026-07-28 revision side by side until clients have moved: per-request handling with
   `server/discover`, headers checked against the body, `input_required` relayed through the
   guard, task handles bound to the caller, and trace context passed through.
9. **Reference-pattern docs.** Each layer's documentation page has a short section saying what
   the hosted reference service does, what infra-plane does, and where they differ, so people
   adopting infra-plane can map it to designs they already know.

## Consequences

- The gateway's API and configuration become a versioned contract between two deployables in
  stage 3. Until then, both halves ship in one image and one release.
- Partial failure is possible in stage 3, which is why decision 7 is set now.
- Two audit chains have to tell one story. The Audit page joins them by trace id (ADR-0111).
- ADR-0015's rule stays: the core copies no knowledge. Parsing and vector indexes are built
  inside knowledge engines such as Akashic, not in the core.
- The new ports (guard, sandbox, delegation, memory) each get their own spec, and an ADR where
  the card makes a decision this one doesn't. Their order and dependencies live on the board.
- Some cards depend on others for safety, not just for code: the sandbox needs the guard and
  policy over tool calls first.

## Open questions

- **Memory wiki.** Where its folder lives (its own git repository, a folder in a knowledge
  engine, or an external memory service as an adapter), and whether notes drawn only from the
  operator's own words may be accepted without confirmation. Recommendation: its own git
  repository, and always confirm at first.
- **Delegation with an identity provider.** Standard token exchange in common identity providers
  needs a subject token that the provider issued itself. Operators may need to sign in through
  that provider, brokering the existing sign-in. Check before the delegation spec is written.

## References

- ADR-0005, ADR-0006, ADR-0008, ADR-0009, ADR-0012, ADR-0013, ADR-0015, ADR-0023, ADR-0050,
  ADR-0051, ADR-0070, ADR-0071, ADR-0100, ADR-0101, ADR-0111, ADR-0117.
- Spec 068 (answer evals), spec 122 (judge calibration).
- MCP specification, revision 2026-07-28.
- RFC 8693, OAuth 2.0 Token Exchange.
