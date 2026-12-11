# Contract: timeline API and MCP tool

## `GET /api/timeline`

Signed-in operator (session) or the same callers that may read `/api/audit`. Audited as
`timeline.list` (a read).

Query: `from`, `to`, `entity`, `kind` (repeatable, or comma-separated), `actor`, `limit`,
`cursor` (see data-model `TimelineQuery`).

- `200` → `timelinePageSchema` (`packages/contracts/src/timeline.ts`).
- `400` → the shared error envelope with one of these codes, appended to the registry:
  - `timeline.invalid_filter`: a bad `from`/`to`/`entity`/`kind`/`actor`/`limit`, or `from > to`.
    The message names the parameter.
  - `timeline.invalid_cursor`: a cursor that does not decode.
- `401` signed out, as every other route.

One unreachable source is not an error: `200` with its name in `unreachable`.

## MCP tool `list_timeline`

Read tool, available to agent keys. Input: the same fields as the query, typed (kinds as an
array). Output: the same `TimelinePage` JSON, as the tool's structured content and as text.
Audited as `list_timeline` with surface `mcp`. Description text: "List recent changes across the
estate, newest first: plans, applied changes, backup runs, restore proofs and agent keys.
Filter by time window, entity, kind and actor."

If TASK-90 has merged first, the tool is a registry entry instead (runbook, shared files).

## Web

- `/timeline?from=&to=&entity=&kind=&actor=`: the page. Time window presets: last hour, last 24
  hours, last 7 days, all (default: last 7 days). The address carries the filters.
- Entity Changes tab: `/estate/vms/:vmid/changes` and `/estate/nodes/:node/changes` (route names
  as TASK-97 settles them), the same list with `entity` fixed and not shown as a filter.
