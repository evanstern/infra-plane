# Research: Workload runtime

## R1. Runtime-neutral port (Operator rule)

- **Decision:** one `WorkloadRuntimePort` with neutral nouns (host, stack, workload, volume,
  network, log line) and a `capabilities()` record. Docker is the first adapter; Podman and
  systemd are later adapters with no core change. Recorded as **ADR-0026** in this card.
- **Rationale:** the operator's rule, 2026-12-11: "people may not be using docker for everything
  … Ports and adapters." ADR-0005 already requires it.
- **Alternatives:** a Docker-shaped "container-runtime" port (rejected: a systemd service has no
  image, no network list, and would need fake values).

## R2. How the server reaches a Docker engine (OC-4)

- **Decision:** a read-limited Docker socket proxy (relay) on each host, reached over HTTP(S) at a
  configured URL; optional bearer token from an environment variable named in the host's config.
  The relay allows: `GET /containers/json`, `GET /containers/{id}/json`,
  `GET /containers/{id}/logs`, `GET /volumes`, `GET /networks`, `GET /version`, `GET /_ping`,
  `POST /containers/{id}/restart`, `POST /containers/{id}/stop`. Nothing else.
- **Rationale:** Operator's pick (option A). Least privilege; the adapter speaks the plain Engine
  API, so an mTLS engine socket works later by configuration (an optional CA/cert/key per host).
- **Alternatives:** TLS engine socket (full root-equivalent API); SSH tunnel (shell key per host,
  tunnel lifecycle). Not chosen.

## R3. Stacks from Docker

- **Decision:** a workload's stack is its `com.docker.compose.project` label; no label → the host's
  `ungrouped` stack. A stack's id is `<host>/<stack>`; its route key is URL-encoded.
- **Volumes/networks:** listed per host; attached to a stack when a workload of the stack mounts or
  joins them; otherwise shown under `ungrouped`.

## R4. Plans for workloads (gate)

- **Decision:**
  - `PLAN_ACTIONS` gains `workload.restart` and `workload.stop`.
  - `PlanTarget` becomes a union: the built VM target (stored records without `kind` read as
    `vm`) and `{ kind: "workload", host, stack, workloadId, workloadName, vmid: number | null }`.
    The top-level `vmid` copy is null for a host not placed on a VM.
  - The gate's action handling is split into **action families** behind one internal interface
    (validate params, precheck, fingerprint, drift fields, run a step). The VM family is today's
    code moved, behaviour unchanged: every existing gate test passes untouched. The workload
    family uses the runtime port.
  - Workload fingerprint: `workloadId`, `image` (reference and digest), `state`, the per-target
    counter. Drift on id or image change, or counter change. State change is a precheck matter:
    stop refuses a workload that is not running; restart accepts any state the adapter allows.
  - A workload step runs synchronously: the adapter call returns; the step's log is one line with
    the result. Timeouts follow the step deadline; a timeout is `unknown`, as for VM steps.
- **Rationale:** reuse approval, expiry, claim, audit and the plan pages (ADR-0009) without a second
  gate; keep the VM path byte-for-byte in behaviour.
- **Alternatives:** a second gate for workloads (rejected: two approval paths); stretching the VM
  target with fake node/vmid values (rejected: lies in the record).

## R5. Logs

- **Decision:** `logs(workload, { tail ≤ 5000, since? })` returns lines; search is a substring
  filter applied in core over at most 5,000 lines; `follow` is an async iterable the API streams
  as SSE and ends on client disconnect. Lines are redacted in core, cut at 4 KB.
- Docker's multiplexed log stream (8-byte frame headers) is decoded in the adapter; TTY containers
  are read raw.

## R6. Polling and the inventory service

- **Decision:** a `RuntimeInventoryService` polls every host on an interval (default 30 s,
  `IP_RUNTIME_POLL_SECONDS`), keeps last-good state per host with `readAt` and `error`, and
  publishes changes like the VM inventory service. Pages read its snapshot; logs and actions go to
  the adapter directly.

## R7. Configuration

- **Decision:** `IP_RUNTIME_HOSTS_FILE` points at a JSON file (deployment configuration, not the
  repo) of `{ name, kind: "docker" | "fake", url?, vmid?, tokenEnv?, caFile?, certFile?, keyFile? }`.
  Unset → no runtime hosts and the feature is absent everywhere (FR-014). `IP_RUNTIME=fake` in the
  demo stack configures fake hosts placed on the fake hypervisor's VMs.

## R8. Surfaces before TASK-90 and TASK-97

- MCP tools are hand-registered if TASK-90's operation registry has not merged; else they are
  registry operations with effect `read`, and the two plan actions are `change` operations.
- The Stack page and the stack level of the estate tree need TASK-97's entity frame, tree and
  tab registration (`apps/web/app/lib/entity-tabs.ts`, nested routes). The web phase waits for it.

## R9. Timeline

- Workload plans reach the timeline through the audit log as `plan.*` and `change.applied`. If
  TASK-69 has merged, this card adds summary words for the two actions and maps a workload target
  to the entity key `stack:<host>/<stack>` (a new entity key kind in the timeline contracts).
