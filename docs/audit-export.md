# Audit export: the audit log as OpenTelemetry GenAI spans

The audit log (ADR-0009, ADR-0085) is a hash-chained record of every tool call, change and
decision. It can be exported as OpenTelemetry spans so the same facts show up in a trace viewer
beside the rest of your telemetry. The decision is ADR-0111 and the design is
`specs/123-audit-spans/`.

The audit table stays the record of truth. Spans are a projection of its rows: they are computed
when asked for and never stored as a second log.

This page is written so a person, or an assistant helping a person, can set an export up from
start to finish: write the file, give the collector's token by reference, verify it.

## Version pinned

The span names and attributes follow the OpenTelemetry GenAI semantic conventions **v1.37.0**. The
conventions are still in development status and change between releases, so the version is pinned
here, in ADR-0111 and in the code (`AUDIT_SEMCONV_VERSION`), and every batch names it in the
scope's schema URL. Note that v1.37.0 was chosen without being checked live against
opentelemetry.io when this was built; check the attribute names against the version your viewer
expects before relying on them.

## What a span is

One span per audit row. Rows are grouped into traces:

| Grouping key (first that applies) | Trace                                         |
| --------------------------------- | --------------------------------------------- |
| `conversationId` and `turnId`     | one assistant turn                            |
| `planId`                          | one plan's lifecycle: propose, approve, apply |
| neither                           | a single-span trace for that row              |

Ids are deterministic, so an export can be repeated and compared. The trace id is the first 32 hex
characters of the SHA-256 of the grouping key. A child span's id is the first 16 hex characters of
its row's hash. A root span's id is derived from the key.

| Span                                   | Attributes                                                                                                                           |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `invoke_agent infra-plane` (turn root) | `gen_ai.operation.name=invoke_agent`, `gen_ai.agent.name`, `gen_ai.conversation.id`, `gen_ai.request.model` when the turn records it |
| `execute_tool <tool>`                  | `gen_ai.operation.name=execute_tool`, `gen_ai.tool.name`, `gen_ai.tool.call.id` when known                                           |
| `plan <action>` (plan root)            | `infra_plane.plan_id`, `infra_plane.plan_action`                                                                                     |

Every span also carries `infra_plane.audit.seq` and `infra_plane.audit.hash`: the row's position
and hash in the chain. A root span carries the first row's seq and hash, plus
`infra_plane.audit.first_seq`, `infra_plane.audit.last_seq` and `infra_plane.audit.rows`. Other
facts use the `infra_plane.*` namespace: actor, surface, kind (`change` or `read`), target, vmid,
outcome and reason. A refused or failed row has error status; the rest are unset or ok.

An intent row and its result row are two audit rows, so they are two spans.

### Content

No prompt or answer text is exported, because the audit table does not hold it. Tool arguments are
left out too. Setting `IP_AUDIT_EXPORT_CONTENT=args` adds each row's own `args` as
`infra_plane.args`. It is an environment setting on purpose: it cannot be changed from the app.

## Download a range

On the Audit page choose "Export spans". It downloads OTLP JSON for the filters you applied. The
API is `GET /api/audit/export` with `from`, `to`, `fromSeq`, `toSeq`, `actor`, `vmid`, `outcome`,
`planId`, `surface` and `kind`. A download is capped at 10,000 rows; when it stops short the
newest rows are kept, and the response headers `X-Export-Rows`, `X-Export-Spans`,
`X-Export-Limit`, `X-Export-Truncated` and `X-Export-Next-To-Seq` say so. The page shows the
same. It needs the same right as reading the audit log, and the download is itself audited (tool
`export_audit_spans`, a read).

## Push to a collector

The push is off until configured. It sends OTLP/HTTP JSON to `<endpoint>/v1/traces`.

### The file

`IP_AUDIT_EXPORT_FILE` is the path of a YAML or JSON file (a realm section named `auditExport`,
see `docs/realm.schema.json`). `example.internal` is a placeholder:

```yaml
adapter: otlp-http
endpoint: https://collector.example.internal:4318
headers:
  - name: Authorization
    env: AUDIT_EXPORT_TOKEN
    prefix: "Bearer "
serviceName: infra-plane
intervalSec: 60
settleSec: 120
batchRows: 500
backfill: false
enabled: true
```

| Key           | Default       | Meaning                                                                                   |
| ------------- | ------------- | ----------------------------------------------------------------------------------------- |
| `adapter`     | `otlp-http`   | `otlp-http`, or `fake` (keeps spans in memory, for tests and the demo).                   |
| `endpoint`    | none          | Required for `otlp-http`. An http(s) URL without credentials.                             |
| `headers`     | none          | Up to 10 request headers, each with a secret reference (below).                           |
| `serviceName` | `infra-plane` | The resource's `service.name`.                                                            |
| `intervalSec` | `60`          | Seconds between pushes, 10 to 86400.                                                      |
| `settleSec`   | `120`         | A trace is sent once its newest row is this old, so a turn leaves as one trace.           |
| `batchRows`   | `500`         | Most audit rows in a request. A trace is never split across requests.                     |
| `backfill`    | `false`       | `false`: the first push starts after the newest row. `true`: it starts at the oldest row. |
| `enabled`     | `true`        | `false` keeps the settings and stops the push.                                            |

A bad file stops start-up with a message that names the file, the key and this page.

### Headers and secrets

A header's value is never written in the file, stored in the app or returned by it. Name it by a
reference: `env` (the name of an environment variable) or `file` (an absolute path whose first
line is the value), exactly one of the two. `prefix` is text put before the value. The value is
read when a batch is sent. A reference to something that is not set fails the push with a message
and sends nothing. Settings shows the reference (`env:AUDIT_EXPORT_TOKEN`) and whether it is set,
never the value.

### Settings > Audit export

Settings > Audit export shows the effective settings, where they come from (file or app), the
cursor, the last push and the last error. An operator can set fields, turn the push off and on,
and "Reset to file values". App values override the file's fields of the same name and are never
written back to the file. A change reaches the next push with no restart.

### How the push behaves

- It runs at least once per row, in `seq` order, and the cursor moves only when the collector
  accepts a batch. A failed push is retried with backoff, then on the next interval.
- The first run does not send history unless `backfill` is `true`: it starts after the newest row.
- A trace waits for the settle window, so a turn goes as one trace. The cursor stops below the
  oldest waiting row, so no row is skipped.
- A row dated in the future (a clock that moved) waits until it is no longer in the future.

## Collector examples

All hosts are placeholders.

**OpenTelemetry Collector.** An OTLP/HTTP receiver:

```yaml
receivers:
  otlp:
    protocols:
      http:
        endpoint: 0.0.0.0:4318
exporters:
  debug: {}
service:
  pipelines:
    traces:
      receivers: [otlp]
      exporters: [debug]
```

Set `endpoint: http://collector.example.internal:4318`.

**Grafana Tempo.** Tempo takes OTLP/HTTP on its distributor's 4318. Set
`endpoint: http://tempo.example.internal:4318`, and an `Authorization` or tenant header by
reference if your gateway needs one.

**Jaeger.** Jaeger v2 accepts OTLP/HTTP on 4318: set
`endpoint: http://jaeger.example.internal:4318`.

## Verify an export

Take a span from the viewer and read its `infra_plane.audit.seq` and `infra_plane.audit.hash`. On
the Audit page, find the row with that seq; its hash must be the same. A span with no matching row, or a different hash, did not come from
this log.

## Approval screens

Spec 123 also checked every approval screen. The raw change (the exact action, parameters, steps,
command or diff) always comes from the stored plan, never from an agent's or the assistant's
summary, and approving sends the plan's version, so a plan that changed after it was shown is
refused with `stale-version`. See `specs/123-audit-spans/spec.md`, "Notes (T006)".
