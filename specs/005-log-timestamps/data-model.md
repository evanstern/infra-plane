# Data model: task log

## TaskLogRecord (record type `task-log`)

| Field | Type | Rule |
|---|---|---|
| `id` | string | `urn:infra-plane:task-log:<plan-uuid>:<step-index>` |
| `version` | number | compare-and-set counter; starts at 1 |
| `createdAt` | Date | time of the first capture write |
| `planId` | string | the plan's URN |
| `step` | number | the step index |
| `taskRef` | string | the hypervisor task the lines came from |
| `lines` | `{ n: number; text: string; at: string }[]` | in received order; `text` redacted; `at` ISO 8601 receive time |
| `cursor` | number | the hypervisor's `nextLine` after the last stored page |
| `complete` | boolean | true only after the drain that follows a final task status |
| `truncated` | boolean | true once the cap was reached; no line is stored after that |

State transitions: created on the first poll that returns lines (or by the drain), grows by
compare-and-set, and ends with `complete: true`. A record never loses lines.

Required store capability: `conditionalWrite`.

## ServedTaskLogPage (core → server, MCP)

| Field | Type | Rule |
|---|---|---|
| `lines` | `{ n: number; text: string; at: string \| null }[]` | stored lines carry `at`; live lines carry `null` |
| `nextLine` | number | the served cursor: stored positions first, then live positions past the stored cursor |
| `truncated` | boolean | the stored log hit the cap |
