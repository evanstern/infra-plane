---

task: TASK-30
title: Chatbot UI stack and monorepo layout — evaluation of the operator's proposal
date: 2026-12-10
status: Decided
decided-by: operator
---

# Chatbot UI stack and monorepo layout

This record evaluates the operator's proposal of 2026-12-10 against the code on `main`
(`efbcce1`) and ADR-0001 to ADR-0017. It ends with the calls only the operator can make. They
are answered and recorded below, and one ADR per decision is written from this record.

## The proposal

1. Base the chatbot on **AI SDK UI** and shadcn **AI Elements**.
2. **React Router 8** as the UI, server-rendered where possible.
3. The API in Fastify, plain Node, Hono, or whatever fits.
4. **shadcn/ui** and **Tailwind CSS**.
5. A **Turborepo** monorepo: separate apps for api, web, mcp and others as needed, and shared
   packages for UI configuration, components, contracts and logic.
6. **zod** for schema validation throughout.
7. **Shared error codes.**

## Summary

| #   | Proposal               | Today                                                                    | Verdict                                                     |
| --- | ---------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------- |
| 1a  | AI SDK UI              | Hand-written SSE client and reducer (`apps/web/app/lib/qa-stream.ts`)    | Adopt on the client. Keep the LLM port; see D1.             |
| 1b  | AI Elements            | Hand-built `qa-conversation.tsx` and `ds/citation-chip.tsx`              | Adopt as the base, restyled to Signal. See D2.              |
| 2   | React Router 8, SSR    | Already true: `react-router` 8.5.3, served by the Hono process           | No change. Already ADR-0012.                                |
| 3   | API framework          | Already Hono 5                                                           | Keep Hono. No new decision.                                 |
| 4   | shadcn/ui and Tailwind | Already true: `components.json` (new-york, Radix), Tailwind 4            | No change in kind. The components move to a shared package. |
| 5a  | Turborepo              | pnpm workspace, root `tsc -b`, root Vitest, no task runner               | Adopt. See D3.                                              |
| 5b  | Separate apps          | `apps/server` (API, MCP, auth, wiring) and `apps/web`                    | Adopt as packages. One process or several is Q1.            |
| 5c  | Shared packages        | `packages/core` and eleven adapter packages; no ui or contracts          | Adopt. See D4.                                              |
| 6   | zod throughout         | zod 4 in `core`, `server`, `source-akashic`; web types are hand-mirrored | Adopt, at trust boundaries. See D5.                         |
| 7   | Shared error codes     | Three unrelated vocabularies                                             | Adopt one public registry. See D6.                          |

More of the proposal is already in place than it may appear. The real changes are four: the chat
client and stream format (D1, D2), the task runner (D3), the package layout (D4), and one
contract package that carries schemas and error codes (D5, D6).

## D1. AI SDK UI for the chat client

### What it is

AI SDK UI is the client half of the AI SDK. In React it is the `useChat` hook from
`@ai-sdk/react`. The hook owns the message list, the request status (`submitted`, `streaming`,
`ready`, `error`), `stop()` and `regenerate()`. It reads a server-sent-event stream called the
UI message stream protocol through a transport object.

The documentation examples use Next.js, but nothing in the hook depends on it. React, Vue,
Svelte and Angular are supported. React Router is not named, and does not need to be: the hook
runs in the browser and takes a URL.

### What matters for infra-plane

- **The server does not have to use the AI SDK to call the model.** The protocol is documented
  for custom backends: JSON chunks over SSE, a `data: [DONE]` terminator, and the header
  `x-vercel-ai-ui-message-stream: v1`. This is what keeps ADR-0006 (LLM access through the
  provider port) intact. The AI SDK's model-calling half (`streamText` and the provider
  packages) is not adopted.
- **Custom typed data parts fit ADR-0010.** The protocol carries `data-*` chunks with an
  application-defined payload. A data part that is sent again with the same id replaces the
  earlier one in place. That is the shape of a level-3 verdict arriving after its sentence.
- **Its built-in source parts do not fit ADR-0010.** `source-url` and `source-document` carry a
  URL or a title and nothing else. A citation here also carries a handle, a version, three
  validation levels and a staleness check. Citations therefore ride data parts, not source
  parts.

### Proposed mapping

`POST /api/qa/turns` keeps its semantics (specs/007-cited-qa/contracts/qa-surfaces.md) and
changes its wire format:

| Today's event | UI message stream chunk                                                                   |
| ------------- | ----------------------------------------------------------------------------------------- |
| `turn`        | `start` with `messageId` set to the answer id; conversation and turn in `messageMetadata` |
| `sources`     | `data-sources`                                                                            |
| `sentence`    | `data-sentence`, with the sentence index as its id                                        |
| `verdict`     | the same `data-sentence` id, sent again with the citation's level 3 filled in             |
| `abstain`     | `data-abstain`                                                                            |
| `error`       | `error`, whose text carries a shared error code (D6)                                      |
| `done`        | `finish`, with `cutOff` in `messageMetadata`                                              |

Whether answer prose also travels as `text-*` chunks is left to the spec. Levels 1 and 2 run
before a sentence is displayed (ADR-0010), so the sentence is the natural unit.

### Proposed decision

- The web app uses `useChat` with a transport pointed at the API. The hand-written parser,
  reducer and fetch call in `qa-stream.ts` are removed.
- The API emits the UI message stream protocol. The emitter lives in the API app, outside the
  core. The core keeps producing its own domain events.
- The AI SDK is a dependency of the web app and, for stream helpers only, of the API app.
  `scripts/check-boundaries.mjs` gains `ai` and `@ai-sdk/*` as forbidden imports for the core.
- ADR-0006 and ADR-0010 stand unchanged.

### Costs and risks

- The MCP surface (spec 017, one citation view for the UI and MCP) does not use this protocol.
  Both surfaces must be fed from the same core events, so the protocol stays a presentation
  detail of the web API.
- Stream error text is masked by default in the SDK's helpers. The emitter must send the shared
  code on purpose.
- The existing Q&A tests around the parser and reducer are rewritten against the new format.
  The stream-lifecycle behaviour from spec 014 (heartbeat, drain, cut-off) must be re-proved.

## D2. AI Elements for the chat components

### What it is

AI Elements now lives in the shadcn/ui documentation as a set of patterns, each composed from
shadcn/ui components. There is no package. The code is copied into the project and owned there.
Each pattern exists in Base UI, Radix UI and React Aria variants.

Patterns that map onto infra-plane:

| Pattern                  | Use here                                                       |
| ------------------------ | -------------------------------------------------------------- |
| Chat, Message            | The conversation thread and one turn                           |
| Prompt Input             | The question field                                             |
| Inline Citation, Sources | The base of the citation chip and the searched-sources line    |
| Confirmation             | Approve or deny before a tool runs: the ADR-0009 gate, in chat |
| Plan, Task, Tool         | Lifecycle plans and their steps, when actions arrive in chat   |
| Reasoning                | Not used until a model's reasoning is exposed                  |

### What matters for infra-plane

- The web app's primitives are the Radix build (`radix-ui`, style `new-york`). The Radix
  variants are the ones to copy.
- Inline Citation is a hover card on a button showing a title, a host name and a link.
  ADR-0010 requires more: the level-3 state, the version, the last-updated time and a stale
  badge. The pattern is a base to extend, not a replacement for `ds/citation-chip.tsx`.
- The Signal direction (TASK-9) governs appearance. Copied patterns take their colours from the
  shadcn CSS variables, which already resolve to the Signal tokens. They must pass
  `pnpm tokens` and the contrast pairs like any other component.
- The Q&A accessibility fixes from spec 019 (keyboard-reachable source link, scoped live
  region) are requirements on the rebuilt components, not behaviour the patterns give for free.

### Proposed decision

- Chat surfaces are built from AI Elements patterns, Radix variant, copied into the shared UI
  package (D4) and restyled to Signal.
- Where a pattern shows less than an accepted ADR requires, the pattern is extended.
- The rebuilt chat screen is a design-rounds task, because its layout is a choice the operator
  makes by looking at options.

## D3. Turborepo

### Today

One pnpm workspace. The root `check` script runs lint, the boundary and token checks, `tsc -b`
across project references, the web build and Vitest, in that order, every time.

### Proposed decision

- Add Turborepo over the existing pnpm workspace. pnpm stays the package manager.
- Every package declares its own `build`, `typecheck`, `test` and `lint` scripts. `turbo.json`
  declares the task graph. The root scripts and CI call `turbo run`.
- Caching is local and in CI through the runner's cache. No remote cache service.
- ADR-0017 (native builds, doc-only skip) is unaffected. The Dockerfile may later use
  `turbo prune` to shrink the build context; that is not part of this decision.

### Costs and risks

- Root-level Vitest and the `tsconfig.test.json` arrangement from spec 010 are split per
  package. This is mechanical work, but it touches every package.
- The gain is modest at thirteen packages. It grows with the split in D4.

## D4. Apps and shared packages

### Proposed layout

```
apps/
  api      HTTP API routes, auth, the Q&A stream emitter
  mcp      MCP tools and the Streamable HTTP endpoint
  web      React Router 8, server-rendered
  server   composition root: builds the adapters, mounts api, mcp and web   (see Q1)
packages/
  contracts   zod schemas, inferred types and error codes for every wire surface
  ui          shadcn primitives, the Signal design-system components, AI Elements patterns, tokens
  config      shared TypeScript, Biome and Tailwind configuration
  core        domain, application operations and ports ("logic"), as today
  <adapters>  the eleven adapter packages, as today
```

### What matters for infra-plane

- **"Logic" already has a home.** `packages/core` holds the operations that the API, the MCP
  tools and the UI loaders all call (ADR-0012). No new logic package is needed.
- **The contract package removes real duplication.** `apps/web/app/lib/qa-stream.ts` re-declares
  core types by hand, with comments such as "mirrors core's `Level3Reason`". Spec 015
  (contract catch-up) exists because the copies drifted.
- **Dependency rule.** `contracts` depends on zod and nothing else. Every app and the core may
  import it. ADR-0005 holds: the core still imports no adapter and no vendor SDK. The boundary
  check is extended to say so.
- **ADR-0012 says "one process".** Separate apps can mean separate packages in one process, or
  separate processes. The two are very different in cost. This is Q1.

### Recommendation on Q1

Separate packages, one process, one image.

- Today the UI's loaders call core operations in-process through `WebLoadContext`. Separate
  processes turn each of those into an HTTP call with its own session forwarding, error
  mapping and readiness ordering.
- The deployment is one container behind one authenticating proxy. Three containers mean three
  upstreams, three health checks and a changed Compose example (ADR-0014, ADR-0016).
- Nothing is lost. Each app exports a request handler, so splitting one out later is a change
  to the composition root. ADR-0012 already notes this.

The operator chose one process and one image (Q1), so ADR-0012 item 2 stands.

## D5. zod throughout

### Proposed decision

zod schemas are the single definition of every shape that crosses a trust boundary. Types are
inferred from them and never written twice.

| Boundary                                  | Rule                                                                                                 |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| HTTP request bodies, params and queries   | Parsed in the API before any operation runs                                                          |
| HTTP responses and stream chunks          | Built from contract schemas; the web client parses them (`useChat` data-part schemas for the stream) |
| MCP tool inputs and outputs               | The same contract schemas the API uses                                                               |
| Environment configuration                 | Parsed once at start-up, as today                                                                    |
| Responses from external systems           | Parsed in the adapter before they reach the core                                                     |
| Calls between packages inside the process | Typed, not re-parsed                                                                                 |

The last row matters. "Throughout" means every boundary, not every function call.

## D6. Shared error codes

### Today

Three vocabularies that do not know about each other:

- `PortErrorCode` in the core: `Unreachable`, `NotFound`, `Forbidden`, and so on.
- The Q&A stream's `error` event: `model-unavailable`, `internal`.
- The HTTP API's status codes with free-text messages, wrapped by the web's `ApiError`.

### Proposed decision

- One public error-code registry in `packages/contracts`: a zod enum of stable kebab-case
  codes. Each code has an HTTP status, a retryable flag and a default operator-facing message.
- One error envelope for HTTP responses: `{ error: { code, message, details? } }`. The same
  code appears in the stream's `error` chunk and in MCP tool errors.
- `PortErrorCode` stays as the internal vocabulary of the ports (constitution Principle II).
  The API and MCP apps map port errors to public codes in one place each.
- Abstain reasons and level-3 reasons are outcomes, not errors. They move to the contract
  package as their own enums and stay out of the error registry.
- Messages follow ADR-0002: no host names, addresses or other site data in an error body.

## Operator's calls

| #   | Question                                                                                 | Recommendation         | Answer                                                                                                                         |
| --- | ---------------------------------------------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Q1  | Do separate apps run as one process and one image, or as separate services?              | One process, one image | The operator chose "One process, one image" on a decision card, 2026-12-10. The single-container deployment stays.             |
| Q2  | Does the AI SDK stay on the UI side, with the LLM port (ADR-0006) unchanged?             | Yes                    | Proceeding on the recommendation; the operator was told it and did not object. Ratified when the ADR pull request is approved. |
| Q3  | Does the API stay on Hono?                                                               | Yes; no reason to move | Proceeding on the recommendation; the operator was told it and did not object. Ratified when the ADR pull request is approved. |
| Q4  | Are the AI Elements patterns copied in their Radix variant, matching today's primitives? | Yes                    | Proceeding on the recommendation; the operator was told it and did not object. Ratified when the ADR pull request is approved. |

## ADRs

| ADR                                                  | Title                                                            | Relation to accepted ADRs                   |
| ---------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------- |
| [0018](../adr/0018-chat-client-ai-sdk-ui.md)         | Chat client on AI SDK UI and the UI message stream protocol      | Builds on 0006 and 0010; changes neither    |
| [0019](../adr/0019-chat-components-ai-elements.md)   | Chat components from AI Elements patterns in a shared UI package | Builds on the TASK-9 direction              |
| [0020](../adr/0020-turborepo-apps-and-packages.md)   | Turborepo workspace with separate apps and shared packages       | Builds on 0012; item 2 (one process) stands |
| [0021](../adr/0021-contracts-zod-and-error-codes.md) | One contract package: zod schemas and shared error codes         | Builds on 0005 and 0012                     |

## Migration, in dependency order

Each line becomes one board task, and one PR, after the ADRs are accepted.

1. Turborepo over the pnpm workspace: per-package scripts, `turbo.json`, CI.
2. `packages/contracts`: schemas, error registry and envelope; the web stops mirroring types.
3. `packages/ui` and `packages/config`: move the primitives, the design-system components and
   the tokens.
4. Split `apps/server` into `apps/api`, `apps/mcp` and the composition root.
5. The Q&A endpoint emits the UI message stream protocol.
6. The chat screen is rebuilt on `useChat` and AI Elements (design rounds, then a spec).

Tasks 2 and 3 can run in parallel after task 1. Task 5 needs task 2. Task 6 needs tasks 3 and 5.

## References

- AI SDK UI overview: <https://ai-sdk.dev/docs/ai-sdk-ui/overview>
- UI message stream protocol: <https://ai-sdk.dev/docs/ai-sdk-ui/stream-protocol>
- AI Elements: <https://ui.shadcn.com/docs/ai-elements>
- ADR-0005, ADR-0006, ADR-0009, ADR-0010, ADR-0012, ADR-0014, ADR-0016, ADR-0017.
- `docs/decisions/task-9-design-direction.md`.
- specs/007-cited-qa, specs/014-qa-stream-lifecycle, specs/015-contract-catch-up,
  specs/017-mcp-parity, specs/019-qa-web-fixes.
