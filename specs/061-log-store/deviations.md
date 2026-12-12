# Deviations: Log store (spec 061)

Record of every place the build departs from, or could not verify, the spec, plan, research and
contract. The spec files themselves are unchanged.

## D1. VictoriaLogs endpoints and field names are unverified (T005)

The adapter was written from research R2 and recalled documentation, against a local fixture
server only. No live VictoriaLogs was contacted. Unverified, to check against a live instance
before production:

- `GET|POST /select/logsql/query` with `query`, `limit`, `start`, `end`, answering JSON lines with
  `_time`, `_msg`, `_stream` and other fields.
- `GET|POST /select/logsql/hits` with `query`, `start`, `end`, `step`, answering
  `hits[].timestamps` and `hits[].values`.
- The default level field name `level` and the stream-filter versus field-filter choice.
- `limit` semantics: the adapter asks for `limit + 1` lines to learn whether more exist.
- Retention is never read from the store; it comes from the configured `retentionDays` or is null.
- Bearer and basic authentication headers.

## D2. Wire names that collide with the display block (T002)

`display.ts` already exports `logLineSchema` and `logPageSchema`/`LogPage` (the assistant log block).
The contract's `LogPage` is therefore `logQueryPageSchema` / `LogQueryPage` in `logs.ts`, and the
store line is `storeLogLineSchema` / `StoreLogLineView`. Shapes follow the contract. Beyond the
contract's text, the schemas add: `LogQueryPage.retentionDays` (edge case: window longer than
retention), `PatternReport.scanned/sampled` (US3 scenario 3), `QueryDraft.kind/metric` (R6), and
registry retryable flags (`store_refused` and `draft_failed` retryable).

## D3. Unverified details of the VictoriaLogs adapter, in full (T005)

Beyond D1, the adapter assumes, and the fixture server mimics:

- Requests are `POST` with a form-encoded body (`query`, `start`, `end`, `limit`, `step`); the
  store is assumed to accept POST on both routes as it does GET.
- `query()` appends `| sort by (_time desc) | limit N+1` to the compiled text, because `limit`
  alone is not known to return the newest lines. `queryNative()` sends the operator's text as
  written plus a `limit` parameter of N+1, because appended pipes could break a text that already
  ends in `stats` or similar; its lines are sorted newest first client-side, so "newest N" is the
  operator's to ask for with a `sort` pipe.
- Field filters (`label:="value"`) are used for every selector, not stream filters
  (`{label="value"}`); stream filters are faster in the store but need the label to be a stream
  field, which the adapter cannot know. A deployment whose labels are stream fields works either way.
- Level filtering is an exact, case-sensitive match on `level:="error"`; a store whose levels are
  spelled `ERROR` or `err` will not match the neutral level. The reply is normalised
  (`ERROR`, `err`, `fatal`, `warning`, `trace` and similar map to the four levels) but the filter
  cannot be. The core phase should surface this, or a later change can compile levels as an `or`
  of spellings.
- A reply is NDJSON; `_time`, `_msg` are required, fields starting with `_` are dropped from
  labels, every other string field is a label.
- `hits` answers `{"hits":[{"fields":{},"timestamps":[...],"values":[...]}]}`; entries are summed
  by timestamp. Whether empty buckets are included is unknown, so the core must fill gaps.
- The store's refusal text on a 4xx is carried, redacted and cut at 300 characters, in the
  `Invalid` message.

## D4. Port cannot express AND between labels (R1, for the core phase)

`LogQuery.selectors` are OR-ed and `LabelSelector` is one label and value. Research R3 maps a
workload to "host + container" (an AND) and a stack to "host + project". The built port follows R1
exactly, so a core mapping that needs an AND has to pick the narrowest single label (for example
the container name) or R1 must grow a grouped selector (`selectors: LabelSelector[][]`, AND inside
a group, OR between groups). This is a decision for the core phase; nothing in T001 to T005
depends on it. Both adapters would change in one place each (`compileLogsQL`, `compileFake`/`matching`).

## D5. Count buckets (T003 to T005)

`countOverTime` returns the buckets the store reports, ascending. Neither adapter fills empty
buckets; the core fills gaps for the chart.
