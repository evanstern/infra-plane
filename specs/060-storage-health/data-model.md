# Data model: Storage health

## Stored

- `capacity-sample`: `{ id, subject, usedBytes, totalBytes, at }`. Subject is a share key, a
  volume key `volume:<instance>/<id>` (used only as a sample subject, not a page), or
  `vm:<id>/disk`.

## Read models

- **StorageInstanceView**: `{ name, kind, capabilities, reachable, lastReadAt, error code | null }`.
- **ShareView**: `{ key, instance, name, volume: { id, name, status } | null, protocols,
  usedBytes, quotaBytes, capacity: ok|filling|full|unknown, fillDate | null, mounts: { host, vm,
  mountPoint, mode, state, latencyMs, at }[], at }`.
- **Forecast**: `{ subject, method: "linear", windowDays, horizonDays, samples: n, spanDays,
  slopeBytesPerDay | null, fillDate | null, usedPct | null, state }`.
- **StorageReport**: `{ subjects: (ShareView | VolumeRow | VmDiskRow)[], instances, readAt }`.
