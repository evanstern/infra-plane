# Alerts and silent-failure detectors

infra-plane receives alerts from the monitors you already run, groups them per entity, shows each
group in the Inbox and pushes it to your phone. It also watches for what stays quiet: a job that
stopped checking in, a workload that is up but idle, a backup that stopped running. The decision is
[ADR-0029](adr/0029-alert-intake-and-notifier-ports.md); the design is
`specs/059-alerts-and-detectors/`.

infra-plane only receives alerts and sends pushes. It never writes to a monitor, and it never
changes the estate because of an alert.

## A real sender or notifier needs the operator's go-ahead

Do not point a monitor at infra-plane, or infra-plane at a real notifier, until the operator has
said so for that one. Development and tests use the fake notifier (`IP_ALERTS=fake`) and local
fixture servers only. Everything below uses placeholders; replace them in deployment
configuration, never in this repository.

## The alerts file

Set `IP_ALERTS_FILE` to the path of a YAML or JSON file. Without it (and without
`IP_ALERTS=fake`) the feature is absent: every `/api/alerts/...` route answers 404 and the pages
show nothing about it.

```yaml
defaults: { groupWindow: 5m, staleAfter: 2h, repeatAfter: 4h, evaluateEvery: 60s }
senders:
  - { name: uptime, format: generic, tokenEnv: IP_ALERT_TOKEN_UPTIME }
  - { name: prometheus, format: alertmanager, tokenEnv: IP_ALERT_TOKEN_PROM }
notifiers:
  - name: phone
    kind: gotify
    url: https://gotify.example.internal
    tokenEnv: IP_GOTIFY_TOKEN
    linkBase: https://infra-plane.example.internal
routes:
  - { name: critical, match: { severity: [critical] }, notifiers: [phone], sendResolved: true }
  - { name: default, match: {}, notifiers: [phone], repeatAfter: 12h }
detectors:
  - { name: nightly-backup, kind: freshness, entity: "vm:101", event: backup.run, within: 26h }
  - { name: cron-sync, kind: heartbeat, entity: "stack:example/sync", every: 1h, token: uptime }
  - {
      name: transcoder,
      kind: activity,
      entity: "workload:example/transcoder",
      floorPct: 1,
      window: 30m,
    }
```

Durations are a whole number and a unit: `30s`, `5m`, `2h`, `1d`. A problem in the file stops
start-up with a message that names the file, the entry and the rule.

### Secrets

No secret is written in the file. A sender's `tokenEnv` and a notifier's `tokenEnv` name an
environment variable; infra-plane reads each once at start-up. A variable that is unset stops
start-up and the message names the variable, never a value. Keep the values in your secret store.

### `defaults`

| Field           | Meaning                                                                                     | Default |
| --------------- | ------------------------------------------------------------------------------------------- | ------- |
| `groupWindow`   | Read, kept for a later grouping rule; a new alert joins the open group of its entity today. | `5m`    |
| `staleAfter`    | An alert its sender stopped repeating is resolved (as "unknown") after this long.           | `2h`    |
| `repeatAfter`   | A group that is still open is pushed again after this long.                                 | `4h`    |
| `evaluateEvery` | How often stale alerts, down checks and pushes are re-evaluated.                            | `60s`   |

### `senders`

| Field        | Meaning                                                            |
| ------------ | ------------------------------------------------------------------ |
| `name`       | Unique. Appears in the endpoint address and on the alerts it sent. |
| `format`     | `generic` or `alertmanager`.                                       |
| `tokenEnv`   | Environment variable holding this sender's bearer token.           |
| `staleAfter` | Optional. Overrides the default for this sender's alerts.          |

### `notifiers`

| Field      | Meaning                                                                         |
| ---------- | ------------------------------------------------------------------------------- |
| `name`     | Unique. Routes refer to it.                                                     |
| `kind`     | `gotify`. (`fake` is refused here; it exists only through `IP_ALERTS=fake`.)    |
| `url`      | Base URL of the notifier.                                                       |
| `tokenEnv` | Environment variable holding the notifier's application token.                  |
| `linkBase` | Public origin of infra-plane, for the link in a push. Default: `IP_PUBLIC_URL`. |

You may declare several notifiers; a route can send to more than one.

### `routes`

Routes are tried in file order and the first match wins. A route with an empty `match` takes
everything that is left. A group that no route matches is shown in the Inbox but not pushed.

| Field          | Meaning                                                                                                                             |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `match`        | Any of `severity` (list), `entityPrefix` (list, for example `vm:` or `stack:example/`), `sender` (list). All given keys must match. |
| `notifiers`    | Names of the notifiers to push to.                                                                                                  |
| `sendResolved` | Also push once when the group resolves. Default `false`.                                                                            |
| `repeatAfter`  | Overrides the default repeat interval for this route.                                                                               |

A snoozed or dismissed Inbox item is not pushed again until it returns.

### `detectors`

A detector is a check whose source is infra-plane itself. A failing one appears in the Health
report as `detectors:<name>`, becomes an Inbox item and is pushed like any alert.

| Kind        | Fields                                                                   | Down when                                                                                    |
| ----------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `heartbeat` | `every`, optional `grace`, `token` (the sender whose token pings it)     | No ping within `every` plus `grace` (default 10% of `every`, at least a minute).             |
| `activity`  | `container` (`<host>/<name>`), `host`, or `entity`; `floorPct`, `window` | The window is full, every CPU sample in it is below `floorPct`, and the workload is running. |
| `freshness` | `entity`, `event` (a Timeline kind such as `backup.run`), `within`       | The newest event of that kind for the entity is older than `within`, or there is none.       |

A detector that cannot tell (the window is still filling, the metrics source is unreachable, the
Timeline could not be read) is shown as silent with the reason, never as up.

## Sending alerts to infra-plane

Both endpoints sit outside the operator session. The credential is the sender's token, sent as
`Authorization: Bearer <token>`. A body over 256 KB is refused (413) and a sender is limited to 60
requests a minute (429).

```text
POST /api/alerts/intake/<sender>        the sender's format      -> 202 { "accepted": [...] }
POST /api/alerts/heartbeats/<detector>  empty body               -> 204
```

### The generic format

```sh
curl -X POST https://infra-plane.example.internal/api/alerts/intake/uptime \
  -H "Authorization: Bearer $IP_ALERT_TOKEN_UPTIME" \
  -H "Content-Type: application/json" \
  -d '{"alerts":[{"id":"disk-data","status":"firing","severity":"critical",
       "name":"Disk almost full","summary":"98% used","entity":"vm:101"}]}'
```

`status` is `firing` or `resolved`. `severity` is `critical`, `warning` (default) or `info`. `id`
is the sender's own id for the alert (sent again to repeat or to resolve it); `entity` places the
alert on a VM, node, stack or workload (`vm:101`, `node:<name>`, `stack:<host>/<stack>`,
`workload:<host>/<id>`, `host:<name>`). `labels` and `startedAt` are optional. Up to 100 alerts per
request.

### Alertmanager

Declare the sender with `format: alertmanager`, then add a webhook receiver (placeholders):

```yaml
receivers:
  - name: infra-plane
    webhook_configs:
      - url: https://infra-plane.example.internal/api/alerts/intake/prometheus
        send_resolved: true
        http_config:
          authorization:
            type: Bearer
            credentials_file: /etc/alertmanager/infra-plane-token
```

The alert name is `labels.alertname`; the severity is `labels.severity` when it is `critical`,
`warning` or `info`, else `warning`; the summary is `annotations.summary`; an `entity` label
places the alert, otherwise infra-plane tries `instance` and `host` against its inventory.

### Gatus and other monitors

Any monitor that can send a webhook can use the generic format: point its custom alert provider at
the intake address with the bearer header and a body like the one above. A monitor that cannot
format a body can post `resolved` and `firing` from a small script.

### Heartbeats

A `heartbeat` detector names a sender with `token`. The job pings when it finishes:

```sh
curl -fsS -X POST -H "Authorization: Bearer $IP_ALERT_TOKEN_UPTIME" \
  https://infra-plane.example.internal/api/alerts/heartbeats/cron-sync
```

## Pushing to Gotify

Create an application in Gotify, keep its token in the secret store, and name the variable in
`tokenEnv`. infra-plane sends `POST <url>/message` with the token in `X-Gotify-Key`. The push
carries the group's title, severity (as Gotify priority), the entity, a link to the Inbox item and
markdown. Gotify has no action buttons, so the link is the action. A failed push is retried with
backoff and every attempt is recorded; an alert is never lost because Gotify was down.

Settings, Notifications lists the notifiers, routes, senders and detectors, and "Send a test"
sends one test push through a notifier. The test is operator-only and is audited.

## The demo

`IP_ALERTS=fake` (set in `deploy/compose.demo.yaml`) configures a fake notifier `demo-push`, a
`generic` sender `demo` with the public demo token `demo-token`, a default route that also pushes
resolved, and one detector of each kind on demo entities. `IP_ALERTS_CONTROL_PORT` opens a small
control port: `POST /heartbeats/demo-heartbeat/lapse` makes the demo heartbeat late and
`POST /heartbeats/demo-heartbeat/ping` restores it. The walk-through is
`specs/059-alerts-and-detectors/quickstart.md`.
