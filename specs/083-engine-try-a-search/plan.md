# Plan: Try a search (spec 083, TASK-137, card CE-2)

## Files touched

| Area      | Files                                                                                                                                                        |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Contracts | `packages/contracts/src/engines.ts`: request, hit, item and result schemas; `lastAnsweredAt` on the engine detail                                           |
| Core      | `app/engines/service.ts` (`trySearch`, `tryFetch`), `observe.ts` (`errorCode` exported); `app/operations/engines.ts` (`search_engine`, `fetch_engine_item`); `operations/index.ts`, `tool-sets.ts` (agent set, `engines` port feature), `types.ts` (`engines` service); `assist/profiles.ts` (`estate.engine` tools and suggestion) |
| Server    | `apps/server/src/index.ts`: the tool phase's services carry `engines` (createApp's already did)                                                              |
| API       | `apps/api/src/api/engines.ts`: the two POST routes                                                                                                           |
| Web       | `lib/api.ts`, `lib/engines.ts` (words), `components/engines/try-a-search.tsx`, `engine-overview.tsx`                                                         |
| Docs      | `docs/mcp-sources.md`                                                                                                                                        |
| Tests     | `engines-service`, `engines-operations`, `tool-sets` (core); `engines` (contracts); `engines-api` (server); `engines` (web); `e2e/engines.spec.ts`           |

## Design

- `trySearch` and `tryFetch` call the engine's **observed** port (the same one Q&A uses, cached
  per engine in the service), so a tried call is an ordinary engine call, recorded by the
  decorator and counted toward state. The deadline is `now + (engine.deadlineMs ?? source
  deadline)`. A failure or a timeout is returned as `outcome` plus the decorator's short code, via
  the decorator's own `errorCode`; the service never throws on an engine failure and returns null
  only for an unknown name. Nothing else is called: no router, no fusion, no model.
- The fetched content is cut with `CHUNK_SIZE` (the Q&A chunk length, `domain/chunk.ts`); the
  result says `truncated`.
- API: both routes sit under `/api`, so session and CSRF already applied. They go through
  `audited` with args `{ engine, query | id }`; the succeeded entry's target carries the hit
  count (or `found`), outcome and ms. A body that fails zod is a 400 refused entry; an unknown
  engine is a 404 `not-found` refused entry.
- Operations: read effect, `requires` the `engines` port feature (present when the service holds
  an engine), so tools/list is unchanged on a server with no engine. Both are in the default
  agent set (and so the investigator's), not in the chat base set, and on the `estate.engine`
  profile. Source text is inside the untrusted envelope; `evidence.target` makes the result a
  cited chunk like any tool result.
- Web: the card is one component. The hits are one `<table>` restyled below 700 px (`nav`
  breakpoint): rows become blocks and each cell shows its `data-label` before its value, so a
  hit has one Fetch button at any width.

## Verification

Unit and API tests as listed; the pipeline `turbo run lint lint:root boundaries tokens build
typecheck test eval:demo`; the e2e walk on the demo engine (search, fetch, 390 px stacked hits).
