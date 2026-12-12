# Data model: Alerts and detectors

## Stored records (ADR-0011, infra-plane's own)

### `alert`

| Field         | Type                                     |
| ------------- | ---------------------------------------- |
| `id`          | `<sender>:<fingerprint>:<n>` (n = reopen count) |
| `fingerprint` | `<sender>:<sender fingerprint>`          |
| `sender`      | sender name                              |
| `name`        | string                                   |
| `status`      | `firing`, `resolved`                     |
| `resolution`  | `sender`, `stale` or null                |
| `severity`    | `critical`, `warning`, `info`            |
| `summary`     | string or null                           |
| `labels`      | string map                               |
| `entity`      | entity key or null                       |
| `firstSeen`, `lastSeen`, `resolvedAt` | ISO; `resolvedAt` null while firing |
| `count`       | number                                   |
| `senderStartedAt` | ISO or null                          |
| `groupId`     | string                                   |

### `alert-group`

`{ id, key, entity | null, state: open|closed, severity, memberAlerts: id[], memberChecks:
check id[], openedAt, closedAt | null, lastNotifiedAt | null, notifiedSeverity | null }`.

### `heartbeat`

`{ id: detector name, lastPingAt, pings }`.

### `notification`

`{ id, groupId, notifier, route, attempt, reason: opened|escalated|repeat|resolved|test, outcome:
sent|failed, error code | null, at }`.

## Read models (served)

- **AlertGroupView**: group fields plus members (alert summaries and member checks with state),
  the route that matched, last delivery per notifier.
- **DetectorView**: `{ name, kind, entity, params (no secrets), state, since, reason }`.
- **NotificationSettingsView**: notifiers `{ name, kind, capabilities, lastDelivery }`, routes,
  senders `{ name, format, lastAlertAt }`, detectors, defaults.
