# Alerts and silent-failure detectors

infra-plane receives alerts from the monitors you already run, groups them per entity, shows each
group in the Inbox and pushes it to your phone. It also watches for what stays quiet: a job that
stopped checking in, a workload that is up but idle, a backup that stopped running. The decision is
[ADR-0030](adr/0030-alert-intake-and-notifier-ports.md); the design is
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
| `learned`   | `container`, `host` or `entity`; `signal`; optional tuning (see below)   | Each of the last `sustain` hours is under `dropPct` of its usual level for that hour.        |

A detector that cannot tell (the window is still filling, the metrics source is unreachable, the
Timeline could not be read) is shown as silent with the reason, never as up.

### Learned detectors

A `learned` detector needs no hand-set floor. It compares each of the last hours with what that
subject usually does at that hour of the week, so a nightly backup or an evening of media does not
read as a drop. The decision is
[ADR-0121](adr/0121-learned-baselines-and-metrics-history.md); where the history comes from is on
`docs/metrics-history.md`.

```yaml
detectors:
  - { name: media-vm-quiet, kind: learned, entity: "vm:105" }
  - { name: sync-quiet, kind: learned, container: example/sync, weeks: 6, dropPct: 20, push: true }
  - { name: backups-quiet, kind: learned, entity: "vm:105", signal: events, event: backup.run }
```

| Field                         | Meaning                                                                                                                                                                                                    | Default |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `container`, `host`, `entity` | The subject, as for `activity`: `<host>/<name>` of a container, a host name, or an entity key (`vm:<id>`, `node:<name>`, `host:<name>`, `workload:<host>/<id>`). `signal: events` takes a Timeline entity. | none    |
| `signal`                      | `cpu` (mean CPU percent per hour) or `events` (Timeline events of kind `event` per hour; needs `entity` and `event`).                                                                                      | `cpu`   |
| `weeks`                       | How many past weeks the baseline reads, 1 to 12.                                                                                                                                                           | `4`     |
| `dropPct`                     | A drop is an hour under this percent of its baseline.                                                                                                                                                      | `25`    |
| `sustain`                     | How long the drop must last: a whole number of hours, `1h` to `24h`.                                                                                                                                       | `2h`    |
| `minHistory`                  | History needed before the detector judges. Not longer than `weeks`.                                                                                                                                        | `14d`   |
| `floorPct`                    | A baseline hour at or below this (percent CPU, or events an hour) is too quiet to judge.                                                                                                                   | `0.5`   |
| `push`                        | Push a drop to the notifiers of the matching route. `false`: the Inbox item only.                                                                                                                          | `false` |

**How the baseline is computed.** The baseline for an hour is the median of that same hour of the
week over up to `weeks` past weeks. The hour of the week is read on the wall clock of `IP_TIMEZONE`
(Monday 00:00 is the start of the week), so Tuesday 21:00 stays Tuesday 21:00 across a clock
change. The median ignores one odd week. The detector looks at completed hours only.

**Collecting.** With less than `minHistory` of history the detector is silent and says
`Collecting: 5 of 14 days of history`. It is never up before it can judge. A subject served by
Proxmox or Beszel history usually has enough at once; one served by infra-plane's own hourly
points collects for the first two weeks.

**Down.** When each of the last `sustain` hours is under `dropPct` percent of its baseline, and
each of those baselines is above `floorPct`, the detector is down:

```
Activity 3% of usual for Tue 21:00-23:00 (usual 40%, now 1.2%)
```

A quiet baseline hour (at or below `floorPct`) is too quiet to judge and reads as up. A container
or workload that is not running is not a drop, as for `activity`. A history source that cannot be
read, or an hour without a reading, leaves the detector silent with the reason.

**Inbox only.** A failing `learned` detector becomes an Inbox item (When you can) like any
detector, but it is **not pushed** unless it sets `push: true`. Routes do not apply to it until
then: alert routing skips the notifiers for a detector check whose detector has `push: false` and
still makes the Inbox item. Turn `push` on once you trust the detector.

Settings, Notifications shows each learned detector with the history source that serves it and a
small chart of the last 24 hours against the baseline; the Health report shows the same chart
under its check. An agent reads the same with `get_detector_baseline`.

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
`POST /heartbeats/demo-heartbeat/ping` restores it. The demo's learned detector
`demo-learned-quiet` reads the fake history instance `demo-history` (the default with `IP_ALERTS=fake` and no `IP_HISTORY`; three weeks of a weekly
shape for `vm:9002`); `IP_HISTORY_CONTROL_PORT` opens a control port where
`POST /history/vm:9002/drop` makes its last hours drop, so the detector goes down and the Inbox
shows it (no push), and `POST /history/vm:9002/restore` undoes it. The walk-through is
`specs/059-alerts-and-detectors/quickstart.md`.
