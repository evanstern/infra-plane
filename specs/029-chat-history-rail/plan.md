# Implementation Plan: Chat screen on useChat and AI Elements, History rail layout

**Spec**: `specs/029-chat-history-rail/spec.md` · **Board task**: TASK-36

## Summary

Client-only change in `apps/web` and `packages/ui`. Replace the hand-written stream client with
`useChat`; compose the screen from AI Elements patterns in the chosen layout; keep every
behaviour and marker of the current screen.

## Technical Context

**Language**: TypeScript, React 19, React Router 8 (SSR).
**Primary Dependencies**: `@ai-sdk/react` and `ai`, exact versions, in `apps/web`. `ai` 7.1.4 is
already pinned in `apps/server` as a test dependency; use the same `ai` version and the
`@ai-sdk/react` release that pairs with it. Read the installed types before writing code: the
names below are what the 7.x documentation describes and may differ in detail.
**Testing**: vitest with happy-dom and Testing Library (existing), Playwright e2e in CI only.
**Constraints**: no server, contract or core change; no new colour literal; public repository
(placeholders only in fixtures).

## Design

### Chat state (`apps/web/app/lib/`)

- Define `QaUIMessage = UIMessage<QaMessageMetadata, QaDataParts>` from the contracts.
- A transport built on the SDK's default chat transport with `api: "/api/qa/turns"`, a request
  preparer that sends `{ question, conversationId }` from the last user message and the chat's
  conversation, and the CSRF header. Validate data parts and metadata with the contract schemas
  (the `Chat` / `useChat` options for data-part and metadata schemas).
- **Refusals**: a non-2xx JSON response before the stream is the error envelope. Use a custom
  `fetch` on the transport that reads the envelope and throws the existing `ApiError`, so
  `refusalText` keeps working. A refused question adds no turn: remove the optimistic user
  message on refusal.
- **Stream errors**: an `error` chunk arrives as the chat's error; read it with
  `parseStreamError` from the contracts and show the existing turn-error wording. A stream that
  ends without `finish` shows the existing interrupted wording. Check what the SDK reports in
  that case; if it reports nothing, detect it from the response ending without a `finish` chunk
  in the custom `fetch` or in `onFinish`.
- **Survival across navigation**: today a module-level store keeps a turn streaming while the
  route moves from `/ask` to `/ask/<id>`. Keep that with a small module-level registry of SDK
  `Chat` instances keyed by conversation (a pending key until the `start` chunk's metadata
  gives the conversation id, then re-keyed), passed to `useChat({ chat })`. Navigate when the
  metadata arrives. Never create the registry entry on the server.
- **History**: `getConversation` stays. Stored answers become messages (or are rendered by the
  same turn view from `AnswerView`, whichever keeps the history tests intact). The existing
  refresh of non-final answers stays.
- **Turn view model**: one pure function maps (user message, assistant message, chat status,
  error) to the fields `TurnView` needs today (`status`, `sentences`, `searched`, `abstain`,
  `cutOff`, `retracted`, `error`, `answerId`). Its tests replace the reducer tests. Prefer
  keeping the `TurnState` shape as that view model so `TurnView` and `turnFromAnswer` change
  little.

### Patterns (`packages/ui/src/components/ai/`)

- Take Conversation (scroll area, stick-to-bottom, scroll button), Message and Prompt Input
  from AI Elements, Radix variant. Try the registry (`npx ai-elements@latest` or the shadcn
  registry) first; if the network blocks it, write them by hand to the documented anatomy and
  say so. Strip what is not used. They take props and children only: no `ai` import in
  `packages/ui` (use structural prop types).
- Any extra dependency a pattern brings (for example a stick-to-bottom helper) is added to
  `packages/ui` at an exact version and reported; prefer a few lines of own code over a new
  dependency when the pattern allows.
- New `ds` pieces: `ConversationRail` (presentational: items, current id, error, slots for the
  links so `packages/ui` does not import the router), `AnswerSources` (sources line and count
  pills, built on `StatusBadge` and the state table).

### Screen (`apps/web`)

- `qa-conversation.tsx` becomes the History rail layout: rail, conversation, docked prompt.
  The shell stays. The page keeps its heading "Ask" and its intro line.
- The prompt keeps its label texts, `maxLength`, Ctrl/Cmd+Enter, the "Ask" button name, the
  "Asking..." busy text and the "New conversation" link, because tests and the e2e walk use them.
- The rail loads the first page of `listConversations` in the browser (or in the route loader
  if that fits the signed-out handling of spec 023 better) and refreshes when a new conversation
  is claimed.
- Narrow rail: a Radix Dialog.
- Gallery section for the chat patterns (FR-011) with fixtures in `packages/ui/src/lib/fixtures.ts`.

### Checks

- `scripts/check-boundaries.mjs`: forbid `ai` and `@ai-sdk/*` in `packages/ui`; prove it bites.
- `scripts/check-tokens.mjs` already scans `packages/ui/src` and `apps/web/app`.
- A local smoke of the built app is not possible without Docker for the store; if the server
  can start with in-memory or fake adapters in this repository's test support, use that to take
  screenshots; otherwise render the screen with fixtures in a vitest browser-less test and
  leave the screenshot to the gallery section, and say which was done.

### Documentation

- `docs/design/design-system/README.md`: add the chat patterns to the files table.
- Update comments that name `qa-stream.ts`.
- Do not edit accepted ADRs or the decision record.
