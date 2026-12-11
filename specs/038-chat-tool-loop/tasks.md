# Tasks: Chat tool loop

**Spec**: [spec.md](spec.md) · **Plan**: [plan.md](plan.md)

## Phase 1: Foundations

- [x] T001 LLM port: `toolCalling` capability, `ToolCompletionRequest`, `completeWithTools`
      types; every adapter declares `toolCalling` (false)
- [x] T002 llm-fake: scripted tool-calling mode (a script of call batches then done), tests
- [x] T003 Audit: optional `via`, `conversationId`, `turnId` on `AuditBody` and the contract audit
      schema, hashed when present; old-entry chain verification test; `invokeOperation` accepts
      and writes them
- [x] T004 Contracts: `data-tool` part schema and `ToolStepView`; `AnswerRecord.toolCalls`
      optional

## Phase 2: Core loop (US1, US2, US3)

- [x] T005 `chat.base` tool set; `evidence` on its nine operations (title and as-of)
- [x] T006 `app/qa-tools.ts` tool phase with limits, failure handling, redaction and cap; unit
      tests with the fake LLM (tests first)
- [x] T007 qa.ts integration: tool chunks enter as live chunks; `tool` events emitted; tool steps
      stored on the answer; tests for AC #1 (sentence cites the tool handle), #2 (levels run),
      #3 (toolCalling false: identical to today), #4 (audit entries)
- [x] T008 MCP `ask_question` uses the same loop (agent actor); test

## Phase 3: Adapter

- [x] T009 llm-openai: function calling for `completeWithTools`, opt-in config
      `LLM_TOOL_CALLING`; adapter tests against recorded response shapes

## Phase 4: Stream and UI (US4)

- [x] T010 apps/api maps `tool` events to `data-tool` parts; tests
- [x] T011 packages/ui tool row and steps line (additions §4.10), gallery entry
- [ ] T012 apps/web renders the steps line in answers, live and reloaded; tests
- [ ] T013 Screenshots: Ask with steps folded and expanded, 1280 px and 390 px, light and dark,
      into `specs/038-chat-tool-loop/screens/`
- [ ] T014 Biome, `pnpm check`, deny-list
