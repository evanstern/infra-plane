# Contract: alert surfaces

Wire schemas in `packages/contracts/src/alerts.ts`. New registry codes: `alerts.bad_token` (401),
`alerts.bad_payload` (400), `alerts.unknown_sender` (404), `alerts.too_large` (413),
`alerts.rate_limited` (429), `alerts.unknown_group` (404), `alerts.unknown_notifier` (404).

## Machine endpoints (bearer token of the sender; no session)

| Route                                       | Body                       | Answer                                  |
| ------------------------------------------- | -------------------------- | --------------------------------------- |
| `POST /api/alerts/intake/:sender`           | the sender's format        | 202 `{ accepted: [{ fingerprint, groupId }] }` |
| `POST /api/alerts/heartbeats/:detector`     | empty                      | 204                                     |

A heartbeat's token is the sender token named on the detector (`token: <sender>`).

## Operator endpoints (session; reads audited)

| Route                                   | Answer                     | Audit tool               |
| --------------------------------------- | -------------------------- | ------------------------ |
| `GET /api/alerts/groups?state=open`     | `AlertGroupView[]`         | `alerts.groups`          |
| `GET /api/alerts/groups/:id`            | `AlertGroupView`           | `alerts.group`           |
| `GET /api/alerts/detectors`             | `DetectorView[]`           | `alerts.detectors`       |
| `GET /api/alerts/settings`              | `NotificationSettingsView` | `alerts.settings`        |
| `POST /api/alerts/notifiers/:name/test` | 202                        | `alerts.test_notifier` (write, operator only) |

With no `IP_ALERTS_FILE` and not `IP_ALERTS=fake`, every route answers 404 and the feature is
absent from the pages.

## Operations (ADR-0022, effect read)

- `list_alert_groups { state?, entity? }`
- `get_alert_group { id }`
- `list_detectors { entity?, state? }`

## Inbox

`alert.group`: group from severity (critical → Cannot wait; warning, info → This week); pill
Check: down; title "<n> alerts on <entity>" or the single alert's name; evidence rows one per
member (sender, name, count, last seen); next action opens the entity's Health tab (or the group's
evidence when unplaced). `check.down` skips checks that are a member of an open group.

## Timeline

`alert.fired` (actor `sender:<name>` or `system:detectors`), `alert.resolved` (outcome `ok`, or
`unknown` for stale), `notification.sent` (outcome `ok` or `failed`).

## Web

Settings → "Notifications": notifiers (with "Send a test"), routes, senders, detectors. The
Health report and Health tab show detector checks (kind `detector`) with no change beyond the kind
label.

## Configuration (`IP_ALERTS_FILE`, YAML or JSON, validated by zod)

```yaml
defaults: { groupWindow: 5m, staleAfter: 2h, repeatAfter: 4h, evaluateEvery: 60s }
senders:
  - { name: uptime, format: generic, tokenEnv: IP_ALERT_TOKEN_UPTIME }
notifiers:
  - { name: phone, kind: gotify, url: https://gotify.example.internal, tokenEnv: IP_GOTIFY_TOKEN }
routes:
  - { name: critical, match: { severity: [critical] }, notifiers: [phone], sendResolved: true }
  - { name: default, match: {}, notifiers: [phone], repeatAfter: 12h }
detectors:
  - { name: nightly-backup, kind: freshness, entity: "vm:101", event: backup.run, within: 26h }
  - { name: cron-sync, kind: heartbeat, entity: "stack:example/sync", every: 1h, token: uptime }
  - { name: transcoder, kind: activity, entity: "workload:example/transcoder", floorPct: 1, window: 30m }
```
