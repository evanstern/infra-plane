# Plan: Context engines in the Estate (spec 082, TASK-136, card CE-1)

## Files touched

| Area      | Files                                                                                                                                                                                                                         |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Design    | `docs/design/design-system/additions-proposal.md` (new §5a, written first, D13); `packages/ui/src/lib/states.ts` (Engine and Capability families); `apps/web/app/routes/design.tsx` gallery; `e2e/gallery.spec.ts` count      |
| Contracts | `packages/contracts/src/engines.ts` (new); `assist.ts` (two profile ids and contexts); `settings.ts` removed                                                                                                                  |
| Core      | `packages/core/src/app/engines/` (`records.ts`, `observe.ts`, `state.ts`, `service.ts`); `ports/record-store.ts` (`engine-call`); `startup-checks.ts`; `app/assist/profiles.ts`, `context.ts`                                    |
| Server    | `qa-wiring.ts` (`engines`), `engines-wiring.ts` (new, `withEngines`), `app.ts`, `index.ts`, `env.ts`, `record-types.ts`, `config.ts` (`new` reserved), `mcp-sources-wiring.ts` (`sourceSettingsOf` removed)                    |
| API       | `apps/api/src/api/engines.ts` (new), `app.ts`, `env.ts`; `settings.ts` removed                                                                                                                                                  |
| Web       | tree (`lib/tree.ts`, `estate-tree.tsx`, `shell-data.ts`), `lib/entity-tabs.ts`, `entity-frame.tsx`, `lib/engines.ts`, `components/engines/*`, routes `estate.engines*.tsx`, `routes.ts`, `views.ts`, `assist.ts`, Sources line (`qa-conversation.tsx`, `personal-sources.ts`), Settings link (`engines-link-section.tsx`) |
| Docs      | `docs/mcp-sources.md`                                                                                                                                                                                                         |
| Tests     | `packages/core/test/engines-*.test.ts`, `packages/contracts/test/engines.test.ts`, `apps/server/test/engines-api.test.ts`, `apps/web/test/engines.test.tsx`, `personal-sources.test.tsx`, `e2e/engines.spec.ts`               |

## Data model: the engine call record

Record type `engine-call` (conditional write). One record per call infra-plane makes of an
engine, written by the observing decorator:

```
id         engine-call:<engine>:<slot>        slot = seq % 500 (a ring per engine)
seq        1, 2, 3 ...                          linear per engine; resumes from the store after a restart
engine     the configured name
op         search | fetch | version
outcome    ok | failed | timed-out
ms         how long the call took
at         ISO time the call ended (createdAt is the same time)
error      short code or null: "unreachable", "invalid", "forbidden", "deadline", "error"
hits       number of hits of a search, else null
```

The error is a code, never the message: an adapter's message or cause may carry text, and the
spec forbids a URL, token or header anywhere. The store has no delete (as for `capacity-sample`
and `image-update-check`), so retention is the ring: 500 calls per engine, and every read keeps
only the last 8 days. Writes are chained per engine so the sequence stays linear, are
fire-and-forget (a store failure is swallowed), and go through compare-and-set on the slot.

State and latency are derived on read (`state.ts`), never stored, from the engine's recorded
searches: `not-searched`; `unreachable` (last 3 all failed or timed out); `slow` (median of the
last 10 over half the search deadline); else `reachable`. The two limits are one
`EngineStateRules` object with those defaults. The latency median and p95 over 7 days are over
the searches that answered.

## Wiring

`buildQaPorts` lists the external engines (`engines`: name, adapter, port, optional deadline):
Akashic when configured (adapter `akashic`), each MCP entry (`source-mcp`, its `timeoutMs` as the
engine's deadline), and in the demo `docs` (`akashic`) and `notes` (`source-mcp`). Built-in
sources are never listed. `withEngines(ports, {store, clock})` builds the `ContextEngineService`
and swaps each engine's port in `sources` for the observed one; it is idempotent, so start-up and
`createApp` both call it. The decorator holds each call to its deadline, so a call past it is
recorded `timed-out` at that moment, and throws `DeadlineMissed` so Q&A names the engine in
`timedOut` as before. The Inbox is bound after the services exist (`bindInbox`), and "Needs you"
counts open items whose entity is `engine:<name>`.

## Contracts

`GET /api/engines` returns `{ engines: EngineSummary[], adapters }`; `GET /api/engines/:engine`
returns `{ engine, capabilities[], latency, runsOn }` (404 for an unknown name). Both are
operator-session, audited once (`engines.list`, `engines.get`). No field can hold a URL, token or
header; a contract test checks the key names and a server test checks every response and every
stored call against a configured token and URL. `GET /api/settings/sources` and its contract are
removed.

## Citations per engine (D5)

The answer record already carries the engine of each citation: every `HandleEntry` has `source`
(the source's name), and a sentence's citation names a handle. The service reads the `answer`
records of the last 7 days (state `answered`) and counts, per registered engine, the citations
whose handle's `source` is the engine and the answers that cite it at least once; the share is
over all answered answers in the window. No record change is needed, so the column does not read
"counting since <date>".

## Web

Tree: a `group:engines` after the Shares group, one `engine` row per engine with the Library
icon, the name in mono, a "personal" mark and the top flag (`Engine` family: only `slow` and
`unreachable` are flags). Routes: `/estate/engines` (table from 700 px, stacked rows with a label
before each cell below, both in the page and switched by the `nav` breakpoint) and
`/estate/engines/:engine` (layout with `EntityFrame kind="engine"`, Overview as the index route).
`ENTITY_TABS.engine` holds only `overview`. The Overview has the Engine facts, At a glance and
the capabilities table. The Sources line links an engine's name and groups an engine that did not
answer under "Not searched" with its reason; built-in names keep their old lines. Settings shows
one line with a link when an engine exists. The `estate.engines` and `estate.engine` assist
profiles are read-only.

## Verification

Unit (core service, state, ring, citations; contracts; server API and secrets; web lib, tree,
list, Overview, Sources line, Settings) and an e2e walk (`e2e/engines.spec.ts`: list, tree,
engine page, Settings link, 390 px stacked list and tab menu). `pnpm check`, the token check and
`scripts/check-denylist.sh`.
