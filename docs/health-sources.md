# Unified health: the sources file

infra-plane joins uptime checks, host and container metrics, the hypervisor's VM state and the
workload runtime's container health into one Health report (`/estate/reports/health`) and a Health
tab on each node, VM and stack page. It also flags checks that never run, never fail or are
misconfigured, and hosts under disk pressure or workloads without a log size cap. The decision is
ADR-0027; the design is `specs/045-unified-health/`.

Every health source is read-only: infra-plane never writes to a monitor.

## A real monitor needs the operator's go-ahead

Do not point infra-plane at a real monitor until the operator has said so for that monitor.
Development and tests use the fake sources (`IP_HEALTH=fake`) and local fixture servers only.
Everything below uses placeholders; replace them in deployment configuration, never in this
repository.

## The sources file

Set `IP_HEALTH_SOURCES_FILE` to the path of a JSON file: an array of sources. Two kinds exist so
far: `gatus` (a check source) and `beszel` (a metrics source). Others are later adapters with no
change to the core.

```json
[
  {
    "name": "uptime",
    "kind": "gatus",
    "url": "https://gatus.example.internal",
    "usernameEnv": "GATUS_USER",
    "passwordEnv": "GATUS_PASSWORD",
    "placement": { "group": "host", "name": "stack" },
    "overrides": { "edge/proxy": "stack:docker-example-01/proxy" },
    "thresholds": { "downAfter": 2, "silentIntervals": 3 }
  },
  {
    "name": "metrics",
    "kind": "beszel",
    "url": "https://beszel.example.internal",
    "identityEnv": "BESZEL_IDENTITY",
    "passwordEnv": "BESZEL_PASSWORD"
  }
]
```

| Field                                        | Meaning                                                                                                                                                    |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                                       | Unique name, shown on the report and in the Inbox.                                                                                                         |
| `kind`                                       | `gatus` or `beszel`. `fake` is refused here; it exists only through `IP_HEALTH=fake`.                                                                      |
| `url`                                        | Base URL of the monitor.                                                                                                                                   |
| `tokenEnv`                                   | Gatus only: name of the environment variable that holds a bearer token.                                                                                    |
| `usernameEnv`, `passwordEnv`                 | Gatus basic auth: names of the environment variables. Give both or neither.                                                                                |
| `identityEnv`, `passwordEnv`                 | Beszel sign-in: names of the environment variables. Both are required.                                                                                     |
| `placement.group`                            | What a monitor's group names: `host` (a runtime host), `vm` (a VM by name) or `ignore`. Default `host`.                                                    |
| `placement.name`                             | What a monitor's name names inside that group: `stack`, `service`, `workload` or `ignore`. Default `stack`.                                                |
| `overrides`                                  | Map from `<group>/<name>` (or the bare name) to an entity key (`vm:<vmid>`, `node:<name>`, `stack:<host>/<stack>`, `workload:<host>/<id>`, `host:<name>`). |
| `thresholds.downAfter`                       | Consecutive failed results that make a check down. Default 2.                                                                                              |
| `thresholds.flapChanges`                     | State changes in the last 20 results that make a check flapping. Default 4.                                                                                |
| `thresholds.silentIntervals`                 | Intervals without a result before a check is silent. Default 3 (15 minutes when the interval is unknown).                                                  |
| `thresholds.neverFailsDays`                  | Days without a failure before a reachability-only check is flagged "never fails". Default 30.                                                              |
| `thresholds.diskWarn`, `thresholds.diskCrit` | Disk use percentages for a warning and a critical finding. Default 80 and 90.                                                                              |

Credentials are never written in the file. A field ending in `Env` names an environment variable;
supply its value through the deployment's secret store. A variable that is unset stops start-up and
the error names the variable, never a value. A check that places on no known entity is listed on
the report as "cannot be placed" with its group and name; add an override to place it.

`IP_HEALTH_POLL_SECONDS` sets how often the sources are read (5 to 3600, default 60). An
unreachable source is named on the report, and its checks keep the state of the last good read.

## Without a sources file

With a workload-runtime host configured but no sources file, the report still shows container
health and the log-cap guard. With neither, the report is empty and says nothing is monitored.

## What reaches the Inbox

A check that is down is an Inbox item under "Cannot wait"; the next action opens the entity's
Health tab. A silent check is an item under "This week"; the next action opens the check in the
report. Both are read-only views of the report and clear themselves when the check recovers.

## Agents

`get_health_report` and `get_entity_health` answer over MCP with the same data as the page, and
health is a live source for cited answers.
