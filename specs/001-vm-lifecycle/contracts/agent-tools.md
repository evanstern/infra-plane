# Contract: agent tools (MCP) and HTTP API

Every capability is one operation in the core's application layer. The UI (through the HTTP
API) and the MCP server call the same operations, so rules, checks and audit are identical
(FR-020).

## Authentication

| Surface | Credential | Can approve? |
|---|---|---|
| UI and HTTP API under `/api` | Operator session cookie (OIDC) | Yes |
| MCP endpoint `/mcp` (Streamable HTTP) | `Authorization: Bearer <agent key>` | **No** |

The MCP endpoint rejects session cookies, and `/api` rejects agent keys, so an agent can never
borrow an operator's authority.

## MCP tools

| Tool | Kind | Input | Output |
|---|---|---|---|
| `list_nodes` | read | — | nodes |
| `list_vms` | read | `{ node? }` | VMs, with `stale` and `confirmedAt` |
| `get_vm` | read | `{ vmid }` | VM |
| `list_snapshots` | read | `{ vmid }` | snapshots |
| `plan_change` | write (plan) | `{ action, vmid, params }` | plan: id, steps, destructive, expiresAt, status |
| `get_plan` | read | `{ planId }` | plan with trail |
| `apply_change` | write (apply) | `{ planId, waitSec? }` | plan: status `applying` or final, steps, task refs |
| `get_task_log` | read | `{ planId, step?, fromLine? }` | log lines and `nextLine` |
| `list_plans` | read | `{ status?, vmid?, from?, to?, cursor? }` | plans, newest first |
| `query_audit` | read | `{ from?, to?, actor?, vmid?, outcome?, cursor? }` | audit entries, newest first |
| `verify_audit` | read | — | `{ intact, firstBrokenSeq? }` |

- `action` is one of `vm.start`, `vm.shutdown`, `vm.reboot`, `snapshot.create`,
  `snapshot.rollback`.
- **There is no approve or reject tool.** An approval exists only through the UI.
- **Operator-only operations** have no agent tool: approve, reject, and agent-key management.
  These are the only exceptions to FR-020.
- **Apply runs on the server**, independent of the calling request. `apply_change` claims the
  plan, starts the steps, and returns when the plan reaches a final state or after `waitSec`
  (default 20, maximum 60), whichever comes first. If the plan is still `applying`, the agent
  calls `get_plan` until it is final. A dropped connection never cancels or repeats an apply.
- `apply_change` on an unapproved, expired, rejected, invalid or already-claimed plan returns a
  tool error naming the reason. Each refusal is audited.
- Tool annotations (`readOnlyHint`, `destructiveHint`) are set for clients, but the server never
  relies on them: enforcement is in the gate.
- Free-text inputs (snapshot description) are data. They are length-limited, stored as given
  and never interpreted.

## HTTP API (UI)

| Method and path | Operation |
|---|---|
| `GET /auth/sign-in`, `GET /auth/callback`, `POST /auth/sign-out` | OIDC flow |
| `GET /api/inventory` | nodes and VMs with staleness |
| `GET /api/inventory/events` | server-sent events: inventory changes |
| `GET /api/vms/:vmid/snapshots` | snapshots |
| `POST /api/plans` | `plan_change` |
| `GET /api/plans/:id` | plan and trail |
| `POST /api/plans/:id/approve`, `POST /api/plans/:id/reject` | approval, body `{ planVersion }` |
| `POST /api/plans/:id/apply` | `apply_change` |
| `GET /api/plans/:id/log` | server-sent events: task log lines |
| `GET /api/audit` | filtered audit query |
| `POST /api/audit/verify` | integrity check |
| `GET/POST /api/agent-keys`, `POST /api/agent-keys/:id/revoke` | key management |
| `GET /healthz` | liveness; reports record-store and hypervisor reachability |

State-changing `/api` calls require a same-origin request with a CSRF token bound to the session.

## Amendment note (2026-12-09)

Spec 005 changes two shapes (`specs/005-log-timestamps/contracts/task-log-read.md`). `get_task_log`
also returns `at` (the server receive time, or null) on each line and a `truncated` flag. The
`GET /api/plans/:id/log` stream adds `at` to each `line` event and sends one `truncated` event
`{step, after}` per truncated step. The text above is unchanged.
