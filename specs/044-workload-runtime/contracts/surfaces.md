# Contract: workload runtime surfaces

All reads are audited (ADR-0009). Wire schemas live in `packages/contracts/src/runtime.ts`.

## HTTP

| Route                                                        | Answer                                   | Audit tool                |
| ------------------------------------------------------------ | ---------------------------------------- | ------------------------- |
| `GET /api/runtime/hosts`                                     | `RuntimeHostState[]`                     | `runtime.hosts`           |
| `GET /api/runtime/hosts/:host/stacks/:stack`                 | stack detail: workloads, volumes, networks (absent when not declared) | `runtime.stack` |
| `GET /api/runtime/hosts/:host/workloads/:id/logs?tail=&since=&q=` | `{ lines, truncated, searchedLines }` | `runtime.logs`            |
| `GET /api/runtime/hosts/:host/workloads/:id/logs/stream`     | SSE of log lines; ends on disconnect     | `runtime.logs_follow`     |
| `POST /api/plans` with `action: "workload.restart"` or `"workload.stop"`, `target: { host, workloadId }` | plan (built route) | `plan_change` |

New registry codes (appended at the end of their group): `runtime.host_not_found` (404),
`runtime.workload_not_found` (404), `runtime.unsupported` (409, the adapter lacks the
capability), `runtime.unreachable` (502).

## MCP

- `list_runtime_hosts` → host states.
- `get_stack { host, stack }` → stack detail.
- `get_workload_logs { host, workloadId, tail?, since?, q? }` → redacted lines.
- `plan_change` accepts the two new actions with `{ host, workloadId }`.

Registry operations instead if TASK-90 has merged (effect `read`; the actions `change`).

## Web (after TASK-97)

- Estate tree: stacks under their VM (or under the realm's "Hosts" group for unplaced hosts), with
  the top flag.
- `/estate/stacks/:stack` (key `<host>/<stack>`, URL-encoded): header (breadcrumb, kind icon, name
  in mono, pills), tabs Overview (workloads, volumes, networks as rows) and Logs (and Changes once
  TASK-69 is in). Each workload row: name, image, state pill, health pill, uptime, restarts, and
  Restart / Stop marked "makes a plan".
- VM Overview: its stacks as rows linking to the Stack page.
