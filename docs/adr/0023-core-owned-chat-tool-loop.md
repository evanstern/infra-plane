---

number: 0023
title: The core owns the chat tool loop
date: 2026-12-11
status: Proposed
tags: [architecture, assistant, chat, safety]
---

# ADR-0023: The core owns the chat tool loop

## Context

The chat retrieves, then answers with citations (`packages/core/src/app/qa.ts`). The LLM
port has no tool-call type, and the stream has three data parts (`data-sources`,
`data-sentence`, `data-abstain`). To let the assistant read live state and draft plans, a loop
must run tools between the model's turns. Where that loop lives decides whether ADR-0006,
ADR-0010 and ADR-0018 still hold. The tools come from the registry of ADR-0022.

## Decision

1. **The core owns the loop.** One turn runs these steps:
   1. The API receives the turn with the conversation id, the profile id and a context
      snapshot of ids (ADR-0025).
   2. The core resolves the tool set: the profile's operations, filtered by port features and
      by the actor's permissions.
   3. The LLM port streams text and tool-call requests.
   4. The core validates each call against the operation's zod input, runs it, and records
      the output as a live chunk with a handle.
   5. The stream carries a tool part for each call and a display part for each shown result
      (ADR-0024).
   6. The loop ends on an answer or at the step limit.
   7. Sentences are validated at levels 1 to 3 as today (ADR-0010).
2. **Tool calling is an optional LLM port feature.** It extends ADR-0006, which already makes
   vendor features optional capabilities. A model without it keeps the retrieve-then-answer
   path, and the context bar says that tools are not available.
3. **The AI SDK's `streamText` stays out of the core.** ADR-0018 is unchanged. The API
   emits the tool and display parts as stream chunks; the core keeps its own domain events.
4. **Each read result becomes a live chunk with a handle** (`S1`, `S2`, and so on), mapped to
   the operation, its target and the time it was read. ADR-0010's three validation levels
   cover tool answers unchanged. A live chunk is live state, so it wins over documents when
   they disagree (ADR-0015).
5. **The stream carries tool parts and display parts** beside the built data parts. A
   display part holds a handle, never data (ADR-0024).
6. **Limits:** at most 8 tool calls a turn, inside the existing 120 s deadline. Both are
   proposed values; reaching either ends the loop and the model answers from what it has.
7. **Safety.**
   - A chat tool call runs as the signed-in operator and is audited with `via: assistant`
     and the conversation and turn ids.
   - Tool output, log lines, document content and pass-through results are untrusted data.
   - No tool result changes the tool set in the middle of a turn.
   - Operations return the names and states of secrets, never values. Outputs pass key-based
     redaction before they reach the model or the stream.
   - Every call is audited from the registry, so chat calls get the wrapper MCP calls have.
   - The assistant cannot approve a plan, cannot apply one, and cannot record a restore
     proof. Approval in chat is the operator's own click (ADR-0022).
   - Fixtures and examples use placeholders (ADR-0002).

## Consequences

- Citation validation needs no new rule: tool answers are cited like documents.
- The LLM port gains an optional tool-call type, and each adapter declares whether it has it.
- The core, not a framework, decides when a call runs, so the safety rules live in one place
  and are testable without a model.
- Tool-using turns cost more time and tokens; the 8-call limit and the deadline bound it.
- Redaction before the model means a secret value never enters a prompt, but a key-based
  redactor can miss a secret under an unexpected key. This needs a test per operation.
- Open for the operator: the loop limits (8 calls, 120 s) are the proposal's numbers, not an
  operator answer.

## References

- ADR-0002, ADR-0006 (LLM port), ADR-0009 (gate writes), ADR-0010 (citations), ADR-0015
  (live state is a source), ADR-0018 (chat client), ADR-0022 (registry).
- `docs/design/assistant/capabilities.md`: the chat tool loop and Safety sections.
- `docs/design/product/SPEC.md` sections 11.10, 11.14 and 11.15.
