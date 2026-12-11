# Implementation Plan: Chat tool loop

**Spec**: [spec.md](spec.md) · **Task**: TASK-91 · **ADR**: 0023 (on 0006, 0010, 0018, 0022)

## Summary

Add an optional tool phase before today's answer phase. The LLM port gains `toolCalling` and
`completeWithTools`; the core runs read operations from a `chat.base` tool set through
`invokeOperation`, turns each result into a live chunk, and hands the chunks to the unchanged
answer path. The stream gains a `data-tool` part; the Ask screen gains the steps line.

## Technical context

TypeScript, zod 4, Vitest, Turborepo, React Router 8, shadcn/ui, Tailwind. Packages:
`packages/core` (`app/qa.ts`, `app/qa-query.ts`, `domain/handles.ts`, `domain/chunk.ts`,
`domain/redact.ts`, `domain/audit.ts`, `app/operations/*`, `ports/llm-provider.ts`),
`packages/llm-openai`, `packages/llm-fake`, `packages/contracts` (`qa.ts` stream parts, audit
schema), `apps/api` (UI message stream mapping, spec 028), `apps/web` (`qa-conversation.tsx`),
`packages/ui` (tool row and steps line per `docs/design/design-system/additions-proposal.md`
§4.10), `apps/server` (composition, config).

## Design

- **Port.** `LlmCapabilities.toolCalling: boolean` (all adapters declare it; fake and openai
  false by default). `completeWithTools?(req: ToolCompletionRequest)`: request carries messages,
  `tools: { name, description, inputSchema (JSON Schema) }[]`, prior tool results as messages,
  deadline; returns `{ kind: "calls"; calls: { id, name, arguments: unknown }[] } | { kind:
  "done" }`.
- **Core loop** `app/qa-tools.ts`: `runToolPhase({ llm, registry, toolSet, services, actor,
  conversationId, turnId, question, sourceTitles, deadline, maxCalls: 8, emit })` returns the
  live chunks and the step records. Unknown tool name or invalid arguments: a failed step fed
  back to the model, counted against the limit. Calls run one at a time.
- **Chunk.** `{ kind: "live", source: "live:<op id>", title: "<op id> · <target>", text: redacted
  capped JSON, asOf }`, through the existing live-chunk path so `allocateHandles` gives them the
  live reserve.
- **qa.ts.** After retrieval, before handle allocation: if `llm.capabilities().toolCalling` and
  the resolved chat set is non-empty, run the tool phase and append its chunks to the new chunks
  as live. Nothing else in the answer path changes.
- **Audit.** `invokeOperation` takes optional `via`, `conversationId`, `turnId`, written onto the
  entries; `AuditBody` and the contract schema gain them as optional fields, hashed when present.
- **Record.** `AnswerRecord.toolCalls?: ToolStepView[]` (absent on old records).
- **Stream.** `data-tool` part schema in `packages/contracts/src/qa.ts`; core `QaEvent` `tool`
  event; `apps/api` maps it; web parses it.
- **UI.** `packages/ui` tool row and steps line components (additions §4.10), shown in the
  answer above the text; folded by default.
- **Config.** `LLM_TOOL_CALLING` (default false) in apps/server config; openai adapter maps.

## Constitution check

ADR-0006 (optional feature), ADR-0009 (no write from chat: read set only), ADR-0010 (live chunks
validated as today), ADR-0012/0020 boundary (core imports no AI SDK), ADR-0018 (data parts),
ADR-0021 (schemas in contracts), ADR-0022/0023.

## Phases

1. Port, fake, contracts, audit fields (foundations, tests first).
2. Core tool phase and qa.ts integration (US1, US2, US3).
3. OpenAI adapter mapping and config.
4. Stream part, API mapping, web steps line, screenshots (US4).

## Gates

`pnpm check`; existing Q&A and MCP golden tests unchanged; e2e in CI; screenshots compared with
`docs/design/product/confirmed/`.
