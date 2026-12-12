# Plan: Retrieval tab (spec 084, TASK-138, card CE-3)

## D1 findings: what the answer record already stores

Checked against `packages/core/src/domain/answer.ts`, `app/qa.ts` and `app/qa-freshness.ts`.

| Needed per answer                         | Stored today?                                                                                                  |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Engine of each citation                   | Yes. `handles[].source` (spec 082 D5); a sentence citation names a handle; `handles[].itemId`, `title`, `ref.version` give the document. |
| Engines routed, timed out, failed         | Yes. `sources.routed`, `sources.timedOut`, `sources.failed` (a timed-out or failed engine is also in `routed`). |
| An engine configured but not routed       | Not as such. It is only the absence from `routed`; whether it was unreachable then comes from the `engine-call` ring (spec 082 D3 rules over the calls before the answer). |
| Outcome of each citation's freshness check | **No.** `answerFreshness` runs on view (`Qa.freshness`, `GET /api/qa/answers/:id/freshness`) and returns the entries; nothing is written. |

So the one missing fact is the freshness outcome. This card adds an optional `freshness` array to the
`AnswerRecord` (`{ handle, state, reason, checkedAt }`, one per handle, no new record type) and
`Qa.freshness` patches it after a check (`storeFreshness` in `qa-freshness.ts`). Stale is state
`stale`; gone is state `unknown` with reason `gone`. Nothing is back-filled, so the tab's meta line
says "Stale and gone count from <date>" (the oldest stored check on the engine's citations in the
window) or that no citation has been checked yet.

## Files touched

| Area      | Files                                                                                                                  |
| --------- | ---------------------------------------------------------------------------------------------------------------------- |
| Contracts | `packages/contracts/src/engines.ts` (`engineRetrievalSchema` and parts)                                                |
| Core      | `domain/answer.ts` (`freshness`); `app/qa-freshness.ts` (`storeFreshness`); `app/qa.ts`; `app/engines/retrieval.ts` (pure read model); `app/engines/service.ts` (`retrieval`, `bindEvals`, `timeZone`); `app/evals/service.ts` (`goldenSets`) |
| Server    | `engines-wiring.ts` (`timeZone`), `app.ts` (`bindEvals`, zone), `index.ts` (zone)                                       |
| API       | `apps/api/src/api/engines.ts` (`GET /api/engines/:engine/retrieval`, audited `engines.retrieval`, 404 unknown)         |
| Web       | `lib/entity-tabs.ts`, `lib/api.ts`, `lib/engines.ts`, `components/engines/engine-retrieval.tsx`, `engine-overview.tsx` (glance line and link), route `estate.engines.$engine.retrieval.tsx`, `routes.ts`, layout tab list |
| Docs      | `docs/mcp-sources.md`                                                                                                  |
| Tests     | `packages/core/test/engines-retrieval.test.ts`, `qa-freshness.test.ts`, `packages/contracts/test/engines.test.ts`, `apps/server/test/engines-api.test.ts`, `apps/web/test/engine-retrieval.test.tsx`, `engines.test.tsx`, `e2e/engines.spec.ts` |

## Read model

`ContextEngineService.retrieval(name, now?)` loads the `answer` records of the last 15 local days
(paged, 200 a page) and the engine's calls (the 8-day ring), then `buildRetrieval` (pure) computes
everything. No engine port method is called. Windows: stat row 7 local days (`addLocalDays`, as the
digest period does), chart the last 14 local days with today last, days keyed in `IP_TIMEZONE`.
Citations are counted per sentence citation of an `answered` answer, as the 082 column does. The
latency is the Overview's: answered searches in the last 168 hours, `latencyOf`.

Evaluation reads `EvalService.goldenSets()` and the newest finished run per set (`list`, `set`
filter), keeps the cases whose `mustCite` has an entry starting `<engine>:`, and scores that subset
with `scoreTotals`.

## Verification

Core test with a fixed clock and seeded records (one answer citing two engines) checked against a
count made on the store; a port that throws on every call; API, contract, web and e2e tests as in
the file list; `turbo run lint lint:root boundaries tokens build typecheck test eval:demo`.
