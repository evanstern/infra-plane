# Contract: log surfaces

Wire schemas in `packages/contracts/src/logs.ts`. Codes: `logs.bad_query` (400),
`logs.unplaced_entity` (400), `logs.store_refused` (502, the store's redacted message),
`logs.no_native` (409), `logs.draft_failed` (502).

## HTTP (session; reads audited)

| Route                          | Body / query                         | Answer                 | Audit tool        |
| ------------------------------ | ------------------------------------ | ---------------------- | ----------------- |
| `POST /api/logs/query`         | `LogQueryInput`                      | `LogPage` (+ `native`) | `logs.query`      |
| `POST /api/logs/native`        | `{ text, from, to, limit }`          | `LogPage`              | `logs.native`     |
| `POST /api/logs/count`         | `LogQueryInput` + `stepSec`          | `LogCounts`            | `logs.count`      |
| `GET /api/logs/new-since`      | `?entity=&hours=24`                  | `PatternReport`        | `logs.new_since`  |
| `POST /api/logs/draft`         | `{ question }`                       | `QueryDraft`           | `logs.draft`      |
| `GET /api/logs/store`          | —                                    | `LogStoreView`         | `logs.store`      |

`LogQueryInput`: `{ entities?: key[], terms?: string[], exclude?: string[], level?, from?, to?,
window?: "15m"|"1h"|"24h"|"7d", limit? }`. With no store configured every route answers 404 and
the feature is absent from the pages.

## Operations (ADR-0022, effect read)

`query_logs`, `count_logs`, `log_patterns` (new since), `draft_log_query` in the default agent
tool set; `query_logs_native` operator-only (not in the default set).

## Web

- `/estate/reports/logs?…` (query in the URL so "Open full size" and links work): question box,
  query fields, native query (read-only, "Edit as <language>" toggle when supported), count chart,
  LogStream; "New since yesterday" as a second tab of the report.
- Logs tab: node and VM (store only); stack and service: store mode with a "Live from the runtime"
  toggle (runtime mode is the built view).
- Settings: "Logs" row: adapter, language, retention, last read.
- The log display block's "Open full size" links to the report with the block's query.

## Configuration (`IP_LOGS_FILE`, JSON)

```json
{
  "store": { "kind": "victorialogs", "name": "logs", "url": "https://logs.example.internal", "tokenEnv": "IP_LOGS_TOKEN", "retentionDays": 30 },
  "labels": { "host": "host", "container": "container_name", "project": "compose_project", "level": "level" },
  "limits": { "uiLines": 500, "apiLines": 5000, "patternScan": 20000 }
}
```
