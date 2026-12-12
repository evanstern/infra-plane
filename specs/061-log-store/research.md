# Research: Log store (spec 061)

## R1. Port

```ts
// packages/core/src/ports/log-query.ts
type LogLevel = "error" | "warn" | "info" | "debug";
interface LogQuery { selectors: LabelSelector[][];  // OR of AND-groups (decided after D4) terms: string[]; excludeTerms: string[];
  level: LogLevel | null; from: Date; to: Date; limit: number }
interface LabelSelector { label: string; value: string }   // the core maps entities to these
interface StoreLogLine { at: Date; labels: Record<string, string>; level: LogLevel | null; text: string }
interface LogStoreCapabilities { nativeQuery: boolean; language: string | null;
  retentionDays: number | null; labels: boolean }
interface LogQueryPort { readonly name: string; readonly kind: string;
  capabilities(): LogStoreCapabilities;
  compile(q: LogQuery): string;
  query(q: LogQuery, deadline: Date): Promise<{ lines: StoreLogLine[]; more: boolean }>;
  countOverTime(q: LogQuery, stepSec: number, deadline: Date): Promise<{ at: Date; count: number }[]>;
  queryNative(text: string, from: Date, to: Date, limit: number, deadline: Date):
    Promise<{ lines: StoreLogLine[]; more: boolean }> }
```

The port speaks labels, not entities; the core maps entity keys to label selectors through the
configured label mapping. `selectors` is a list of groups: labels within a group are AND-ed (host
and container for a workload), groups are OR-ed (several entities). Empty list = no label filter. Adapters throw only
PortError (Unreachable, Forbidden, Invalid with the store's message redacted, Unsupported).

## R2. VictoriaLogs adapter (Q-A)

HTTP API: `GET|POST /select/logsql/query?query=<LogsQL>&limit=<n>&start=<rfc3339>&end=<rfc3339>`
answers JSON lines (`_time`, `_msg`, `_stream`, plus fields). Counts:
`/select/logsql/hits?query=…&step=<d>` answers `hits[].timestamps/values`. Compile:
selectors → `{label="value"}` stream filters or `label:="value"` field filters, OR-ed per entity
with `or`; terms → quoted phrase filters `"term"`; exclude → `-"term"`; level → `level:=error`
(field name configurable, default `level`); time via start/end params. Retention via
`/flags`? Not exposed reliably: `retentionDays` from config (`retentionDays` option), else null.
Auth: optional bearer or basic from env. Field names and endpoints must be checked against a live
instance before production (deviation).

## R2b. Loki adapter (Q-A, the operator's pick)

HTTP API: `GET /loki/api/v1/query_range?query=<LogQL>&start=<ns>&end=<ns>&limit=<n>&direction=backward`
answers `data.result[]` streams (`stream` labels, `values[[ns, line]]`). Counts: the same endpoint
with a metric query `sum(count_over_time(<selector + filters>[<step>s]))` and `step`, answering a
matrix. Compile: each AND-group → a stream selector `{host="a",container_name="b"}`; LogQL has no
OR across stream selectors, so several groups run as parallel queries (at most 10, else
`logs.bad_query`) merged newest first and cut to `limit`; terms → `|= "term"`; exclude →
`!= "term"`; level → `| level="error"` when the level is a label, else `| json | level="error"`
is not assumed: use a label filter only (config `labels.level`). An empty selector list is not
allowed by Loki: the adapter uses `{<hostLabel>=~".+"}`. Multi-tenant header `X-Scope-OrgID`
from config when set. Auth: optional bearer or basic from env. Retention: config
`retentionDays`. `compile` returns the LogQL of the first group, with " (+n more streams)" when
there are several. Endpoint shapes must be checked against a live Loki before production.

## R3. Entity mapping

Config `labels`: `{ host: "host", container: "container_name", project: "compose_project",
service: "service" }`. Mapping: `workload:<h>/<id>` → host + container; `stack:<h>/<s>` → host +
project; `vm:<id>` → host = the VM's runtime host name(s) from inventory placement (TASK-66 R7);
`node:<n>` → host = n; `service:<name>` → the service's stack(s) from the catalog (TASK-46) or
`service` label. Reverse mapping places lines for display; unplaced lines keep their labels.

## R4. Patterns

Template: mask, in order, UUIDs, hex ≥ 8, ISO times, IPv4/IPv6 with port, numbers, quoted strings
→ `<uuid>`, `<hex>`, `<time>`, `<ip>`, `<n>`, `<str>`; collapse whitespace; cut at 200 chars. Scan
up to 20,000 lines per window (query with limit). New = template absent from the previous window;
rising = count ratio ≥ 10 with today's count ≥ 20. Output sorted new first, then by count.

## R5. Drafting (E4)

LLM port completion with a system prompt listing: the allowed fields, the entity keys the
operator's estate has (names only, at most 200, from inventory), the current time and time zone
(`IP_TIMEZONE`), and the rule "return JSON only". Output validated by a zod schema; on invalid
output one retry, then "Could not read that question" with fields left as they were. The draft
never calls the store. Prompt and question are not stored; the draft request is audited as a read
with the question text.

## R6. Metric questions

A question the drafter classifies as a metric question ("cpu", "memory", "disk") returns a draft
of kind `metric` pointing at the entity's Health tab metrics (TASK-66), not a log query. No metric
store is added.

## R7. Limits and safety

UI 500 lines, API and operations 5,000, deadline 10 s; line redaction and 4 KB cut (shared with
runtime-logs); native queries only for the operator (session) and agents with the read capability
`query_logs_native` excluded from the default agent tool set (native text is harder to bound).
