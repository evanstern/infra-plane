# Feature Specification: Chat tool loop over read capabilities

**Feature Branch**: `claude/project-thread-k8jklu` (TASK-91, wave 1 product build sweep, lane B)

**Created**: 2026-12-11

**Status**: Draft

**Input**: Backlog TASK-91. "The chat can call read capabilities and cite their results. LLM
port gains an optional toolCalling feature; the OpenAI-compatible adapter maps it to function
calling; the core runs the loop with a step limit and deadlines; each tool result becomes a live
chunk with a handle; the stream carries tool parts; a model without tool calling keeps the
retrieve-then-answer path." Architecture: ADR-0023 (accepted 2026-12-11), on ADR-0006, 0010,
0018, 0022. Product: SPEC.md section 11.10 and the steps line (additions proposal 4.10).

## Context

Q&A (`packages/core/src/app/qa.ts`) retrieves chunks from context sources, allocates handles
(`S<n>`, `domain/handles.ts`, with `LIVE_RESERVE` slots for live chunks), streams an answer whose
sentences cite handles, and validates each sentence at levels 1 and 2 before release and level 3
in the background. The model never calls a tool. TASK-90 put every MCP tool in a core registry
of `Operation`s with `invokeOperation`, the audit wrapper.

ADR-0023 decides: the core owns the loop; tool calling is an optional LLM port feature; each read
result becomes a live chunk with a handle so ADR-0010 validation covers tool answers unchanged;
the stream carries tool parts; at most 8 tool calls a turn inside the existing 120 s deadline; a
chat tool call runs as the signed-in operator, audited with `via: assistant` and the
conversation and turn ids; tool output is untrusted data; no tool result changes the tool set in
the middle of a turn; secrets are names and states only, redacted before model and stream.

## Design decision for this spec: two phases in one turn

A turn with tool calling runs a **tool phase** and then today's **answer phase**:

1. Tool phase. The core sends the question, the retrieved chunk titles, and the chat tool set
   to the model through `LlmProviderPort.completeWithTools`. The model answers with tool calls
   or with "done". The core validates each call's input with the operation's zod schema, runs it
   through `invokeOperation` (surface `ui`, actor the operator, `via: assistant`), redacts and
   caps the output, and turns it into a live chunk. It repeats until the model says done, 8
   calls have run, or the tool-phase share of the deadline (half of 120 s) passes.
2. Answer phase. Exactly today's path, with the tool chunks added to the handle allocation as
   live chunks (they take the live reserve first). Levels 1 to 3 run unchanged.

With `toolCalling` false, or with an empty chat tool set, the tool phase is skipped and the turn
is byte-for-byte today's.

This keeps one answer path and one validation path; the cost is one extra model round per tool
step, which the 8-call limit bounds.

## User stories

### US1: A live-state question is answered from a tool call, cited (P1)

**Acceptance**:

1. Given a model with tool calling and the fake hypervisor, when the operator asks "is
   vm-example-01 running?", then the tool phase calls `get_vm`, the result becomes a live chunk
   with a handle, and the answer's sentence cites that handle.
2. The citation card names the capability, the target and the age (SPEC 11.10): the chunk's
   title is `<operation id> · <target>` and its as-of time is the call time.
3. Levels 1 to 3 run on that sentence as on any other (AC #2).

### US2: Nothing changes without tool calling (P1)

1. Given `toolCalling: false` (the fake LLM's default and every adapter that does not opt in),
   then the stream, the answer record and the audit log are identical to today's for the same
   question (existing Q&A tests pass unchanged).

### US3: Every chat tool call is audited (P1)

1. Each call writes the `allowed` and outcome entries through `invokeOperation`, with the
   operator as actor, surface `ui`, `via: "assistant"`, the conversation id and the answer (turn)
   id. Old entries without these fields still verify (the hash chain covers fields when present,
   as `actorKey` does).
2. A refused or failed call is audited, appears as a failed tool part, and the loop continues.

### US4: The turn shows its tool calls (P2)

1. The UI message stream carries a `data-tool` part per call (call id, operation id, arguments,
   state running/succeeded/refused/failed, duration, one-line result summary, handle when it
   produced a chunk). Data parts only (spec 028).
2. The Ask screen shows the turn's **steps line**, folded to one line ("3 tool calls") and
   expandable into tool rows (number, capability id, arguments, time, result summary), per the
   additions proposal section 4.10. Read calls carry no effect mark.
3. The answer record stores the turn's tool calls so a reloaded conversation shows the same
   steps line.

## Requirements

- **FR-001** `LlmCapabilities.toolCalling: boolean`; `LlmProviderPort.completeWithTools?(req,
  tools)` returning `{ kind: "calls", calls: [{ id, name, arguments }] } | { kind: "done" }`;
  present only when `toolCalling` is true. Core imports no vendor SDK and no AI SDK.
- **FR-002** `packages/llm-openai` maps it to chat-completions function calling (`tools`,
  `tool_choice: "auto"`, `tool_calls`), opt-in by configuration (`LLM_TOOL_CALLING=true`,
  default false), so a deployed model that lacks function calling is not broken by this change.
- **FR-003** `packages/llm-fake` gains a scripted tool-calling mode for tests and the demo.
- **FR-004** The chat tool set is data (`chat.base`): the read operations over live state:
  `list_nodes`, `list_vms`, `get_vm`, `list_snapshots`, `get_task_log`, `list_plans`,
  `get_plan`, `list_backups`, `get_backup_subject`, resolved with `resolveToolSet` (port
  features). No `record` or `change` operation, no Q&A or audit operation, is in it. The set is
  fixed for the turn.
- **FR-005** Each operation's `evidence` is filled for the chat set: how to title the chunk and
  which field is the as-of time when the result has one (`confirmedAt`), else the call time.
- **FR-006** Tool output → chunk: key-based redaction (`domain/redact.ts`), JSON text capped
  (proposed 8,000 characters, marked cut), source `live:<operation id>`, `live: true`.
- **FR-007** Tool output is untrusted: it is placed in the prompt as data under the existing
  chunk framing, never as instructions.
- **FR-008** Limits: 8 calls a turn; tool phase ends at half the 120 s deadline; a call that
  throws a `PortError` is a failed step, not a failed turn.
- **FR-009** Audit fields `via`, `conversationId`, `turnId` optional on `AuditBody` and in the
  contract's audit entry schema, included in the hash when present.
- **FR-010** `ask_question` over MCP gets the same loop when the model has tool calling (the
  agent's own tool set is not consulted; the chat set applies), audited with the agent as actor.
- **FR-011** No site data; fixtures use placeholders.

## Success criteria

- **SC-001** AC #1 to #4 of the card pass as automated tests with the fakes.
- **SC-002** Existing Q&A, MCP golden and e2e tests pass unchanged.
- **SC-003** Screens: Ask with a steps line folded and expanded, at 1280 px and 390 px, light and
  dark, compared with `docs/design/product/confirmed/`.

## Out of scope

Display blocks (TASK-92), `record`/`change` from chat (TASK-93), profiles (TASK-94), the panel
(TASK-99), streaming tool calls, parallel tool calls.
