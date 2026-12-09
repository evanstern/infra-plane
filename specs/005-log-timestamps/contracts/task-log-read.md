# Contract: task-log reads (2026-12-09, spec 005)

## SSE `GET /api/plans/:id/log`

- `event: line`, data `{ "step": number, "n": number, "text": string, "at"?: string }`. `at` is
  present when the line was captured during apply.
- `event: truncated`, data `{ "step": number, "after": number }`. Sent once per step when its
  stored log hit the cap. Later lines of that step arrive without `at`.
- `event: end`, unchanged.

## MCP `get_task_log`

The result is `{ "lines": [{ "n": number, "text": string, "at": string | null }], "nextLine":
number, "truncated": boolean }`. Pass `nextLine` back as `fromLine` to read on, as before.
