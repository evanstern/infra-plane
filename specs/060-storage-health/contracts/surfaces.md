# Contract: storage surfaces

Wire schemas in `packages/contracts/src/storage.ts`. Registry codes: `storage.bad_share` (400),
`storage.unknown_share` (404), `storage.unknown_instance` (404), `storage.no_remount` (409, the
probe lacks the capability).

## HTTP (session; reads audited)

| Route                                         | Answer                  | Audit tool          |
| --------------------------------------------- | ----------------------- | ------------------- |
| `GET /api/storage/instances`                  | `StorageInstanceView[]` | `storage.instances` |
| `GET /api/storage/shares`                     | `ShareView[]`           | `storage.shares`    |
| `GET /api/storage/shares/:instance/:share`    | `ShareDetail`           | `storage.share`     |
| `GET /api/storage/report`                     | `StorageReport`         | `storage.report`    |
| `GET /api/storage/forecast/:subject`          | `Forecast` + samples    | `storage.forecast`  |

`ShareDetail` holds the share, its volume, client mounts with state, and its forecast with
samples. Remount goes through the existing plans API with action family `storage.remount`
(`{ host, mountPoint, share }`). With no storage configured every route answers 404 and the
feature is absent from the pages.

## Operations (ADR-0022)

- Read: `list_storage { instance? }`, `get_share { share }`, `get_storage_forecast { subject }`.
- Change (plan only, never approve): `propose_remount { host, mountPoint }`.

## Inbox

`storage.will-fill` (This week): pill Capacity: filling (or full); title "<subject> will fill
around <date>" or "<subject> is <n>% full"; evidence rows: used, total, slope per day, window,
read time; body: the chart block; next action "Open the share" or "Open the VM".

## Timeline

`storage.remount` (from the plan's applied change), outcome ok or failed.

## Web

- Estate tree: "Shares" group under the realm; grouped by instance when more than one.
- `/estate/shares/:instance/:share/:tab`, tabs Overview, Health, Dependencies (empty state naming
  TASK-47), Changes.
- `/estate/reports/storage`: subjects with use, Capacity state, fill date; filters by instance
  and state.
- VM Overview: disk use with forecast where samples exist.
- Settings: "Storage" section: instances (adapter, last report, reachable) and mount probes.

## Configuration (`IP_STORAGE_FILE`)

```yaml
sampling: { every: 1h, keepDays: 400 }
forecast: { windowDays: 30, horizonDays: 90, minDays: 7, fullPct: 95 }
instances:
  - { name: nas-a, kind: synology, url: https://nas.example.internal:5001, userEnv: IP_NAS_A_USER, passwordEnv: IP_NAS_A_PASSWORD, caFile: /run/secrets/nas-ca.pem }
probes:
  - { name: ssh, kind: ssh, user: infra-plane, keyFileEnv: IP_MOUNT_SSH_KEY_FILE, knownHostsFile: /run/secrets/known_hosts, every: 60s, timeout: 5s }
mounts:
  - { host: app-01.example.internal, vm: 101, mountPoint: /mnt/media, share: nas-a/media, mode: ro, probe: ssh }
```
