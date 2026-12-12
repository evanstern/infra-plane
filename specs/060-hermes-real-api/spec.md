# Feature Specification: Hermes adapter against the real runs API

**Feature branch:** `claude/project-thread-jm8wq5` · **Card:** TASK-107 · **Spec:** 060
**Status:** Final. Amends spec 052 (D2, D3). ADR-0008 and ADR-0009 stand.

## Context

Spec 052 built the Hermes adapter from documentation, with guessed payload fields. The source of
Hermes Agent v0.23.4 and v1.0.2 (`gateway/platforms/api_server_runs.py`) settles them:

| Fact in the source | Adapter today | Effect |
| --- | --- | --- |
| SSE frames have no `event:` line. The type is the payload's `event`. Each payload has `seq`, also sent as `id:`. | Reads `type`, then `event`. Ignores `seq`. | Works, but seq is recomputed per poll. |
| `tool.started` carries `tool`, `preview` (string) and `tool_call_id`. No arguments object. | Looks for `arguments`. | Arguments are empty. |
| `tool.completed` carries `tool`, `duration`, `error` (boolean), `preview` (at most 500 characters) and `tool_call_id`. In session-authority mode `preview` is always empty. | Looks for `result`. | No summary. A plan id is never found, so the run never pauses. |
| `message.interim` has `already_streamed`. When true, the text also went out as deltas. | Emits both. | Duplicate messages. |
| `previous_response_id` is looked up in the responses store. Runs are not in it. The miss is silent, and it also stops the session history load. | Resume sends the run id there. | The resumed agent has no memory of the run. |
| A finished run's stream is dropped after 300 s. The stream keeps at most 1000 events, then sends `replay.truncated`. Status is kept for 3600 s. | Seq counts events from the start of the first stream. | After a late resume, new events fall below the cursor and are lost. |

## Design decisions

- **D1. The core learns of a plan from its own gate.** `plan_change` is our tool, called with the
  runtime's key. After a successful plan, the operation tells the run service
  `recordPlan(keyId, planId)`. The service attaches the plan to the runtime's only open run and
  holds it in `input-required`. This follows `recordRunbook`. With zero or several open runs on
  the runtime, nothing is attached. A key that belongs to no runtime is not an error: the plan
  stands. A failure to attach is never a failure of `plan_change`.
- **D2. One hold per plan.** A `plan.proposed` event for a plan already in `planIds` does not
  start a hold. Otherwise a late stream event would hold a run whose plan is decided.
- **D3. The run shows the proposal.** `recordPlan` appends no event, because event seq belongs to
  the adapter. `planIds` and `waitingOnPlanId` already drive the run page.
- **D4. Resume by session.** `resume` sends `input` and `session_id`. It never sends
  `previous_response_id`. The session id is the status `session_id`, or the first run id of the
  chain when the status has none (Hermes uses the run id as the session id by default).
- **D5. Stable seq.** Seq is derived from the Hermes payload `seq`, not from a count:
  `chainIndex * 10_000_000 + (frameSeq + 1) * 10 + k`, where `k` is the position of the event among
  those emitted for that frame. The run-start status takes `chainIndex * 10_000_000`. The end
  status of a run takes `chainIndex * 10_000_000 + 9_999_990`. Seq rises but has gaps, which the
  port allows. The returned cursor is the highest seq seen, and never below `after`.
  A frame without `seq` uses its position in the stream.
- **D6. An end status only for a run that ended.** A run in `input-required` by Hermes' own
  approval keeps the status that the `approval.request` frame produced. It takes no end status.
- **D7. Previews.** `preview` joins the candidate lists. A string preview of arguments that is not
  JSON shows as `{ "preview": "<text>" }`. `error: true` on `tool.completed` prefixes the summary
  with `failed: `. An `already_streamed: true` interim closes the open text and adds nothing.
- **D8. Two replies to "approved".** Unchanged: the decision message still names the plan.

## Requirements

- R1 `recordPlan` is called for every actor of kind `agent`, on every surface that runs the operation.
- R2 The MCP tools/list golden file is unchanged.
- R3 Fixtures are rewritten to the true wire shape. No fixture holds a real host, id or secret.
- R4 No live runtime run.

## Success criteria

- SC1 A core test: an open run whose runtime sends no plan event goes to `input-required` after
  `plan_change` with that runtime's key, then resumes after approval.
- SC2 A core test: a `plan.proposed` event for a decided plan does not hold the run again.
- SC3 Adapter tests: resume body; events after resume with the first stream answering 404;
  `replay.truncated`; previews; `already_streamed`.
- SC4 `pnpm check` passes (known baseline: `store-postgres#test` without Docker).

## Out of scope

Scaling past one open run per runtime. Deploying Hermes. Changing the port.
