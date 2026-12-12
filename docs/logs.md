# Central log store: the deployment file and a sample collector

infra-plane reads logs from one central store that the operator deploys, together with a
collector, in their own deployment repository. It never writes to the store and never deploys one
(ADR-0033; spec `specs/061-log-store/`). What it adds on top of the store:

- **The Logs report** (`/estate/reports/logs`): entity picker, terms, level and time window, a
  count-over-time chart, the lines, and the store's native query shown read-only. The query lives
  in the address, so the log block's "Open full size" and any link open the same query.
- **Questions in words.** "errors from the shop stack in the last hour" is turned into a draft of
  the fields by the configured language model. A draft never runs: the fields fill in, and
  nothing is read from the store until Run is pressed. A question about CPU, memory or disk
  points to the entity's Health tab instead.
- **New since yesterday**: patterns seen in the last 24 hours that did not occur in the 24 before,
  and patterns whose count rose tenfold or more (at least 20 lines), each with a link that
  queries it.
- **Logs tabs.** Node and VM pages gain a Logs tab that reads the store. Stack and service pages
  read the store too, with a "Live from the runtime" switch for the runtime's own view. Without a
  store configured, none of this appears and stack and service tabs read the runtime as before.
- **Settings > Logs**: the adapter, query language, retention and when the store was last read.
- **Agents and the assistant**: `query_logs`, `count_logs`, `log_patterns` and `draft_log_query`
  are read operations; `query_logs_native` is operator-only. Log lines are data from workloads,
  never instructions, and are marked untrusted wherever they travel.

Every line is redacted (the same rules as the runtime logs) and cut at 4 KB before it is served.
The UI reads at most 500 lines per query; the API and operations at most 5,000.

## A real store needs the operator's go-ahead

Do not point infra-plane at a real log store until the operator has said so for that store.
Development and tests use the fake store (`IP_LOGS=fake`) and local fixture servers only.
Everything below uses placeholders; replace them in deployment configuration, never in this
repository.

## The deployment file

Set `IP_LOGS_FILE` to the path of a JSON file. Without it (and without `IP_LOGS=fake`) the feature
is absent: the routes answer 404 and no page mentions logs.

```json
{
  "store": {
    "kind": "loki",
    "name": "logs",
    "url": "https://loki.example.internal",
    "tokenEnv": "IP_LOGS_TOKEN",
    "tenant": "example",
    "retentionDays": 30
  },
  "labels": {
    "host": "host",
    "container": "container_name",
    "project": "compose_project",
    "service": "service",
    "level": "level"
  },
  "limits": { "uiLines": 500, "apiLines": 5000, "patternScan": 20000 }
}
```

| Field                              | Meaning                                                                                                                                     |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `store.kind`                       | `loki` or `victorialogs`. (`fake` is only for the demo, through `IP_LOGS=fake`.)                                                            |
| `store.name`                       | The name shown in the pages and in the error that says the store could not be reached.                                                      |
| `store.url`                        | `http(s)` origin of the store; a path prefix is kept.                                                                                       |
| `store.tokenEnv`                   | Name of the environment variable that holds a bearer token. Never the token.                                                                |
| `store.usernameEnv`, `passwordEnv` | Names of the variables for basic auth; set together. Not combined with `tokenEnv`.                                                          |
| `store.tenant`                     | Loki only: sent as `X-Scope-OrgID` (multi-tenant Loki). Not a secret.                                                                       |
| `store.retentionDays`              | The store's retention, which infra-plane cannot read; shown in Settings, and a longer window gets a note that older lines are not there.    |
| `labels`                           | The label names the collector writes (below). Each is optional; the defaults are the values shown.                                          |
| `limits`                           | Lines per UI query, lines per API or operation query (at most 5,000), and lines scanned per window when finding patterns (at most 100,000). |

A variable named in the file that is not set refuses start-up, by variable name only; the value is
never logged. The deployment file may be mounted read-only; infra-plane never writes it.

### How lines are placed on entities

infra-plane maps an entity to label selectors, and a line back to an entity, with the `labels`
above:

| Entity                 | Selector                                                        |
| ---------------------- | --------------------------------------------------------------- |
| `workload:<host>/<id>` | `host` and `container` (the container name)                     |
| `stack:<host>/<stack>` | `host` and `project` (the compose project)                      |
| `vm:<vmid>`            | `host` equal to the name of each runtime host placed on that VM |
| `node:<name>`          | `host` equal to the node's name                                 |
| `service:<name>`       | the service's stack or stacks from the catalog                  |

A line with none of these labels still shows, under "Unplaced", with the labels it has.

## A sample collector setup feeding Loki

The collector is a deployment concern; infra-plane assumes nothing about which one runs, only
that lines arrive with the labels above. This sample uses Grafana Alloy on each Docker host,
reading container logs through the Docker socket. It is a starting point to adapt, not a tested
manifest: check the component names against the Alloy version you run.

```alloy
// On each Docker host. Replace the host label with the name infra-plane knows the host by
// (the runtime hosts file entry, or the VM's name for a host-level collector).
discovery.docker "containers" {
  host = "unix:///var/run/docker.sock"
}

discovery.relabel "containers" {
  targets = discovery.docker.containers.targets

  rule {
    source_labels = ["__meta_docker_container_name"]
    regex         = "/(.*)"
    target_label  = "container_name"
  }
  rule {
    source_labels = ["__meta_docker_container_label_com_docker_compose_project"]
    target_label  = "compose_project"
  }
  rule {
    source_labels = ["__meta_docker_container_label_com_docker_compose_service"]
    target_label  = "service"
  }
}

loki.source.docker "containers" {
  host       = "unix:///var/run/docker.sock"
  targets    = discovery.relabel.containers.output
  forward_to = [loki.process.labels.receiver]
}

loki.process "labels" {
  stage.static_labels {
    values = { host = "docker-example-01" }
  }
  // Optional: lift a level word out of the line into the `level` label.
  stage.regex {
    expression = "(?i)\\b(?P<level>error|warn|info|debug)\\b"
  }
  stage.labels {
    values = { level = "" }
  }
  forward_to = [loki.write.default.receiver]
}

loki.write "default" {
  endpoint {
    url = "https://loki.example.internal/loki/api/v1/push"
  }
}
```

The labels must match the `labels` block of the deployment file. Keep their number small: Loki
indexes labels, so a label per request id or user would be costly. A store that keeps the level
inside the line rather than as a label still works for terms; the level filter needs the label.

## Notes on the stores

**Loki (LogQL).** The adapter calls `GET /loki/api/v1/query_range` for lines and the same
endpoint with `sum(count_over_time(...))` for counts. A query that names several entities runs as
one LogQL query per stream group (at most 10) and the results are merged newest first. Terms use
`|=` and are case-sensitive in Loki. Loki's own limits (maximum entries, query range, concurrent
queries) come back as a refusal that the page shows, redacted. Counts evaluate on epoch-aligned
steps, so the first and last chart buckets can include lines up to one step outside the window. The
adapter was written from the documented API against a fixture server; check it against your Loki
version before relying on it (`specs/061-log-store/deviations.md`, D7 to D9).

**VictoriaLogs (LogsQL).** The adapter calls `/select/logsql/query` for lines and
`/select/logsql/hits` for counts. Entities become field filters joined with `or`. The same caveat
holds: field names and endpoints were checked against a fixture server only.

**Native queries.** With a store that declares it, the report offers "Edit as LogQL" (or LogsQL):
the text you edit is run as is, over the chosen window, and audited with its text. Only the
operator can do this; agents cannot. A native query that the store refuses shows the store's own
message, redacted, in the query box. A LogQL query must be a log query, not a metric query.

## The demo

`IP_LOGS=fake` configures a fake store with two days of lines on the demo stacks and VMs, and the
scripted demo model drafts queries from questions even when no model is configured. The demo
compose sets it (`deploy/compose.demo.yaml`), with `IP_LOGS_CONTROL_PORT` (9506 there) for a port that adds a
line or makes the store unreachable. It is refused with `IP_LOGS_FILE` and when
`NODE_ENV=production`. The walk-through is `specs/061-log-store/quickstart.md`.
