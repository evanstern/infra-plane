# Tasks: Chat screen on useChat and AI Elements, History rail layout

**Input**: `specs/029-chat-history-rail/` (spec.md, plan.md)

**Tests**: written first where a behaviour is new; existing tests are the guard for the rest.

## Phase 1: User Story 1 - Ask and read a cited answer, on the new client (Priority: P1)

- [x] T001 [US1] Add `@ai-sdk/react` and `ai` to `apps/web` at exact versions; read the installed types (`useChat`, `Chat`, transport, data-part and metadata schemas, error and finish reporting); record every difference from plan.md
- [x] T002 [US1] Message type, transport with CSRF and envelope-aware fetch, chat registry; unit tests for request body, refusal, stream error, interrupted stream
- [x] T003 [US1] Turn view model with tests re-expressing the reducer cases of `qa-stream.test.ts`, case for case
- [x] T004 [US1] Switch `qa-conversation.tsx` and history to the new state; `qa-conversation.test.tsx` and `qa-history.test.tsx` pass with every assertion kept
- [x] T005 [US1] Remove `qa-stream.ts` and what is dead in `qa-session.ts`; no hand-written SSE parsing remains

## Phase 2: User Story 3 - Built from shared patterns (Priority: P2)

- [x] T006 [US3] Conversation, Message and Prompt Input patterns in `packages/ui/src/components/ai/` with tests; boundary rule for `packages/ui`, proven to bite

## Phase 3: User Story 2 - The History rail layout (Priority: P1)

- [x] T007 [US2] `ConversationRail` and `AnswerSources` in `packages/ui` with tests (rail list, current marker, error, count pills, zero counts hidden)
- [x] T008 [US2] Compose the screen in the History rail layout from the patterns; rail data, refresh on a new conversation, narrow dialog; tests
- [x] T009 [US2] Gallery section for the chat patterns

## Phase 4: Polish & Cross-Cutting Concerns

- [x] T010 SSR check: `/ask` renders on the server and hydrates with no mismatch (`ssr.test.ts` extended)
- [x] T011 Docs and comments per plan.md
- [ ] T012 Run `pnpm check --continue` and `pnpm format`; screenshots at 1440 and 390 px, light and dark, by the route plan.md allows; list every changed test and fixture

## Dependencies

- Phase 1 first: it changes the state under the existing screen and must be green on its own
  (dispatch 1). Phases 2 to 4 are one dispatch (dispatch 2): the patterns and the layout are
  built together and the screen is not coherent in between.
