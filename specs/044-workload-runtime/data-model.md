# Data model: Workload runtime

No new record type. Plan records gain a workload target (research R4).

## Port types (core)

```text
RuntimeCapabilities {
  stacks: boolean; volumes: boolean; networks: boolean; health: boolean;
  logs: boolean; logsFollow: boolean; restart: boolean; stop: boolean;
}
RuntimeStack     { host; name; workloadIds: string[] }
Workload         { host; stack; id; name; image: { ref: string; digest: string | null } | null;
                   state: "running"|"stopped"|"restarting"|"paused"|"exited"|"unknown";
                   health: "healthy"|"unhealthy"|"starting"|null;
                   startedAt: Date | null; restartCount: number | null; observedAt: Date }
RuntimeVolume    { host; name; driver: string | null; mounts: { workloadId; path }[] }
RuntimeNetwork   { host; name; driver: string | null; workloadIds: string[] }
RuntimeLogLine   { at: Date | null; workloadId; stream: "stdout"|"stderr"|null; text }

WorkloadRuntimePort {
  readonly name: string;           // the host name from configuration
  readonly kind: string;           // "docker" | "fake" | later "podman" | "systemd"
  capabilities(): RuntimeCapabilities
  ping(): Promise<boolean>
  listWorkloads(): Promise<Workload[]>
  listVolumes(): Promise<RuntimeVolume[]>      // only when capabilities().volumes
  listNetworks(): Promise<RuntimeNetwork[]>    // only when capabilities().networks
  getWorkload(id): Promise<Workload | null>
  logs(id, { tail, since? }): Promise<RuntimeLogLine[]>
  followLogs(id, { since?, signal }): AsyncIterable<RuntimeLogLine>   // only when logsFollow
  restart(id, { timeoutSec? }): Promise<void>
  stop(id, { timeoutSec? }): Promise<void>
}
```

Stacks are derived in core from workloads (`stack` field), not listed by the port. Adapters throw
only `PortError` with `Unreachable | NotFound | Forbidden | Conflict | Invalid | Unsupported`.

## Runtime host state (served)

| Field          | Type                        |
| -------------- | --------------------------- |
| `name`         | string                      |
| `kind`         | string                      |
| `vmid`         | number or null              |
| `capabilities` | RuntimeCapabilities         |
| `reachable`    | boolean                     |
| `readAt`       | ISO or null                 |
| `error`        | string or null (redacted)   |
| `stacks`       | `{ name, workloads, running, notRunning, unhealthy }[]` |

## Plan target (union)

- VM (built): `{ kind?: "vm", adapter, node, vmid, name }`.
- Workload: `{ kind: "workload", host, stack, workloadId, workloadName, vmid: number | null }`.

Plan params: `{ timeoutSec?: 1..600 }` for both actions. `destructive`: stop is destructive
(it takes a service down); restart is not.

## Workload fingerprint

`{ workloadId, imageRef, imageDigest, state, targetCounter }`; drift fields: `workloadId`,
`imageRef`, `imageDigest`, `targetCounter`.

## Entity keys

`stack:<host>/<stack>` and `workload:<host>/<id>` join the entity key grammar used by the
timeline and the estate tree.
