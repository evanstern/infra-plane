# Data model: Unified health

No stored records. Read models:

## HealthCheck (served)

| Field        | Type                                                 |
| ------------ | ---------------------------------------------------- |
| `id`         | `<source>:<monitor id>`                              |
| `source`     | source name from configuration, or `runtime`         |
| `name`       | string                                               |
| `group`      | string or null                                       |
| `entity`     | entity key or null (unplaced)                        |
| `kind`       | `http`, `tcp`, `dns`, `container`, `other`           |
| `intervalSec`| number or null                                       |
| `state`      | `up`, `down`, `flapping`, `silent`                   |
| `since`      | ISO or null                                          |
| `last`       | `{ at, success, durationMs, message }` or null       |
| `history`    | up to 50 `{ at, success }`, newest first             |

## MetricsSample (served)

`{ entity: entity key | null, name, status, cpuPct, memPct, diskPct, at, source }`.

## Finding (served)

`{ id, kind: silent|never-fails|misconfigured|disk-pressure|logs-uncapped, severity:
warning|critical, entity: key|null, checkId: string|null, reason: string }`. `reason` is one
sentence, no secrets.

## HealthReport (served)

`{ checks: HealthCheck[] (worst first: down, flapping, silent, up; then entity), findings:
Finding[], metrics: MetricsSample[], sources: { name, kind, reachable, readAt, error }[] }`.

## EntityHealth (served)

`HealthReport` filtered to one entity and its descendants, plus `worst: CheckState | null`.

## Configuration (deployment file `IP_HEALTH_SOURCES_FILE`)

```text
[{ name, kind: "gatus" | "beszel" | "fake", url?, tokenEnv?, usernameEnv?, identityEnv?, passwordEnv?,
   placement?: { group, name }, overrides?: Record<string, entityKey>,
   thresholds?: { downAfter, flapChanges, silentIntervals, neverFailsDays, diskWarn, diskCrit } }]
```
