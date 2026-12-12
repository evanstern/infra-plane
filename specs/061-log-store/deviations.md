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

## D6. Grouped selectors resolve D4 (T005a)

On the operator's amendment the port takes `selectors: LabelSelector[][]` (AND inside a group, OR
between groups; research R1). Empty groups are ignored and no non-empty group means every stream.
`logs-fake` writes `{a="x", b="y" or c="z"}` (comma ANDs, `or` separates groups); `logs-victoria`
writes adjacent field filters for an AND, parenthesised when a group has several selectors, and
`( ... or ... )` between groups. The contract suite gained cases 7 (OR of groups), 7b (AND inside a
group) and 7c (empty list).

## D7. Loki endpoints and shapes are unverified (T005b)

`logs-loki` was written from research R2b and recalled documentation, against a local fixture
server only; no live Loki was contacted. To check against a live instance before production:

- `GET /loki/api/v1/query_range` with `query`, `start`, `end` (nanosecond epoch strings), `limit`,
  `direction=backward`; the answer `{status:"success", data:{resultType:"streams", result:[{stream,
  values:[[ns, line]]}]}}`. The fixture treats `start` as inclusive and `end` as exclusive.
- Counts: `sum(count_over_time(<log query>[<n>s]))` with `step=<n>s`, answering
  `resultType:"matrix"` with `values:[[unixSeconds, "count"]]`. A step with no lines is assumed to
  be absent, not zero; the core fills gaps (D5).
- `X-Scope-OrgID`, bearer and basic headers; an empty selector list as `{host=~".+"}` (the host
  label name is configurable, default `host`).
- Level as a label filter `| level="error"` (works for a stream label or structured metadata; a
  store that keeps the level inside the line needs a different compile). Terms use `|=`, which is
  case-sensitive, unlike the fake and the LogsQL adapter's fixture.
- Loki's own limits (max entries, max series, query time range, max concurrent queries) surface as
  a 4xx and become `Invalid` with the redacted message; a 429 becomes `Unreachable`.
- A native query must be a log query (the adapter refuses text starting with a metric function
  such as `sum(` or `rate(`, and a non-streams answer).

## D8. Loki groups run as parallel queries (T005b)

Each group is one LogQL query (at most 10, else `Invalid`, which the service maps to
`logs.bad_query`), each asked for `limit + 1` lines, merged newest first by nanosecond time and cut
to `limit`; `more` is true when the merge holds more than `limit`. A line that two overlapping
groups both match is returned once (equal time, stream labels and text); counts of overlapping
groups are simply summed and may double count. `compile()` shows the first group's query with
" (+n more streams)".

## D9. Loki count buckets are epoch-aligned steps (T005b)

Evaluation points sit on epoch multiples of the step and count the step before them, so a bucket
starts at point minus step. The first and last buckets can include lines up to one step outside
`from` and `to`. Chart and gap filling use the same epoch grid.

## D10. Pattern templates and scan paging (T008)

- R4 says "IPv4/IPv6 with port"; US3 scenario 1 expects `connection refused to <ip>:<n>`. The
  build masks the address to `<ip>` and leaves the port to the number rule, which gives the
  scenario's text. Hex needs at least one letter a to f (a run of digits is a number). A number
  directly after a letter or underscore is kept (`http2`).
- A store may cap one answer below the scan limit (Loki's default cap is 5,000 entries), so the
  service pages: it reads newest first, then asks again with `to` one millisecond before the oldest
  line returned, until the scan limit or the end of the window. A line sharing that millisecond may
  be skipped at a page boundary. `sampled` is true when either window stopped at the scan limit
  with older lines left; a pattern then called "new" may only be unsampled in the earlier window.
- The example line is the pattern's newest sampled line, redacted and cut; `firstSeen` is the
  oldest sampled line. A rising factor is rounded to one decimal.

## D11. Drafting details (T009)

- The drafter calls `LlmProviderPort.complete` with purpose `answer` (one reply, not a stream), at
  most 700 tokens, and asks for one JSON object with `kind`, `reading`, `entities`, `terms`,
  `exclude`, `level`, `window`, `from`, `to` and `metric`. Times are normalised to UTC `Z` strings
  (the wire schema takes no offsets). A reply with `from` ignores `window`.
- The prompt names at most 200 entity keys (services, stacks, VMs, hosts, nodes, then workloads, in
  that order); VM and workload keys carry their names in parentheses so a question can find them.
- A model that cannot be reached, or is not configured, is `logs.draft_failed` with a message that
  says so ("The language model could not be reached."); invalid output after the one retry is
  `logs.draft_failed` with "Could not read that question." The question box (T013) keeps its
  fields as they were in both cases.
- An entity the model names that cannot be placed stays in `query.entities` and is listed in
  `unplaced`; so is a metric draft's entity. The draft never reads the store; `compile` is not
  called either.
- SC-002's ten questions run through `createFakeLlm` with scripted replies, in
  `packages/llm-fake/test/log-drafts.test.ts` (core tests cannot import the fake package); the
  core tests use the in-test stub LLM, whose `complete` is the judge path.

## D12. Operations, source and wiring details (T010)

- `query_logs`, `count_logs`, `log_patterns`, `draft_log_query` join the default agent set (after
  `get_workload_logs`, in registry order, which makes it 38 operations with every service present);
  `query_logs_native` is in `OPERATOR_ONLY_OPERATIONS`. Each needs `logs.configured`;
  `draft_log_query` also `logs.draft` (a model is configured), `query_logs_native` also
  `logs.native` (the store declares `nativeQuery`). `portFeatures` reads these from the log
  service's `view().nativeQuery` and `draftAvailable`.
- `query_logs`, `log_patterns` and `query_logs_native` return an untrusted envelope
  (`{ untrusted: true, source: "log store <name>", content }`); `count_logs` and
  `draft_log_query` carry no log text and are plain. `query_logs`, `count_logs` and `log_patterns`
  declare evidence with the page's `readAt` as the as-of time. `apps/web/app/lib/agents.ts`
  `UNTRUSTED_TOOLS` should gain `query_logs`, `log_patterns` and `query_logs_native` (web phase).
- Not built here: `display` projectors for `query_logs` (a log block) and `count_logs` (a chart),
  and the "Open full size" link. They belong with the web phase (T013, T014), which owns the
  report URL they must open.
- New `GateErrorCode`s `logs.bad_query`, `logs.unplaced_entity`, `logs.store_refused`,
  `logs.no_native`, `logs.draft_failed` (all already in the contracts registry). Error mapping in
  the service: Unreachable is the existing `unreachable` code with a message that names the store;
  Forbidden is `logs.store_refused`; Invalid is `logs.bad_query` for a neutral query and
  `logs.store_refused` (the store's redacted text) for a native one; Unsupported is `logs.no_native`.
- `LOG_STORE_KINDS` gains `loki`, and the store config gains an optional `tenant`
  (`X-Scope-OrgID`), neither in the contract text; both are needed to configure the Loki adapter.
- `packages/source-logs` serves two live items through the log service: `entity/<key>` (the last
  hour of one entity, newest 60 lines) and `new-since` (24 h patterns). Search is by log words and
  entity names. A store that cannot be reached yields an item that says so, not an error and not
  old lines.
- `LogService.view()` tracks the last good read and the last failure in memory only, so
  `reachable` is true until a read fails and `lastRead` is null until one succeeds; there is no
  background probe.

## D13. Wiring details (T011)

- `IP_LOGS_FILE` is validated by `logsConfigSchema` plus rules the schema cannot hold: `url`
  required and `http(s)`, kind `fake` refused in a file, `usernameEnv` and `passwordEnv` together,
  not with `tokenEnv`, and every named variable set. `IP_LOGS=fake` is refused with the file and
  under `NODE_ENV=production`.
- The log service is built where the catalog exists. `createApp` builds it (and adds the live
  source to the Q&A ports it builds); start-up, which builds its Q&A ports before `createApp`,
  now also builds the catalog and the log service itself (`catalog` and `coverage` are handed to
  `createApp`) and adds the source with `withLogsSource`. `AppDeps` gained `logs` and
  `logsFakeStore` (the demo store shared by the control port and the app).
- The scripted demo model (`createDemoLlm`) gained a draft mode: a prompt that starts with the
  drafting prompt's opening words gets one JSON object read off the question by simple rules
  (entities named in it, a kind word after a name picks between a service and a stack of one name,
  `error`, a window, a CPU/memory/disk pointer). With `IP_LOGS=fake` and no configured model, the
  demo model is used for drafting. A real model, when configured, is used for drafting in the demo.
- `IP_LOGS_CONTROL_PORT` (demo only, with `IP_LOGS=fake`) starts the logs-fake control port;
  the demo compose publishes 9506 (9503 is the demo alerts control, 9504 and 9505 storage and mount).
- A store that cannot be reached answers 503 `unreachable` (the existing code, naming the store),
  not 502; 502 is `logs.store_refused` and `logs.draft_failed`.
- The HTTP routes read through the `api` surface (limit up to 5,000); the web client always sends
  `limit: 500`.

## D14. Web details (T013, T014)

- The report's address codec (`logReportPath`, `logQueryFromSearch`) lives in
  `packages/contracts/src/logs-url.ts` so the core (display "Open full size") and the web app share
  one encoding: repeated `entity`, `term` and `exclude`; `level`; `window` or `from` and `to`;
  `view=new` selects the second tab.
- `query_logs` has a log block (oldest first, so it ends on the newest line) and `count_logs` a
  chart; both open the report with the block's query. The block's lines are the redacted text only.
- The entity Logs tabs poll every 5 s while Follow is on. A stack or service tab appears when the
  host reads logs or a store exists; a service with no stack has the store view only.
- The report is not added to `REPORTS` (the command bar's list) or the Estate page's links, which
  would show it with no store; it is reached from the Logs tabs, "Open full size", links and the
  address.
- The report always runs the query in its address on arrival (no address means the last hour of
  everything). The native query box runs over the chosen relative window.
- Resolved: ADR-0033 and its README row now say Loki is the first adapter (the operator's pick,
  2026-12-12) and VictoriaLogs a second, with grouped selectors; the ADR is new on this branch, so
  it was edited in place.

## D15. Count chart variant and stale-result notice (review fixes)

- `ChartBlock` gained an optional `variant="counts"` prop (default unchanged, so the storage
  capacity chart and the assistant's charts look as before). Counts draw a step line (`stepAfter`,
  no smoothing), whole-number y ticks from 0, x tick labels by span (UTC `HH:mm` up to two days,
  `MM-DD` beyond), and the caption "n lines in the latest bucket". The chart contract payload is
  unchanged.
- Cause of the "Last hour" over two-day results seen in the draft screenshot: the report was opened
  on `window=24h`; Draft only fills the fields (window `1h`) and must not run, so the chart and
  lines were the earlier 24-hour run. Run did apply the window (tested). After a Draft the report
  now says the chart and lines are from the previous query until Run is pressed.

## D16. Runtime stream stays behind the toggle; e2e follows (CI fix)

- The spec already settles the stack Logs tab: with a store it opens on the store view and keeps
  "Live from the runtime" as a switch (spec.md, Built logs stay and US2); both stay reachable on the
  one "Logs" tab. No product change was needed.
- `e2e/runtime.spec.ts` quickstart 4 gained one step before its walk: tick "Live from the runtime".
  Every assertion in the walk (lines, search, Follow, Stop) is unchanged.
- `e2e/shell.spec.ts`: the VM tab list gains "Logs" after "Changes", and End now lands on "Logs".
- `e2e/logs.spec.ts` quickstart 3 counted the Run's read right after a text check that the earlier
  results already satisfied (it failed once in a full-suite run, passed alone). The count now polls.
