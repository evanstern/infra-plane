# Deviations: unified timeline (spec 043)

Notes recorded while building, per tasks.md "Dispatch rules". None changes a kind or a contract.

## D1. Audit tool names confirmed (research R3)

Checked against `apps/api/src/api/*.ts`, `apps/mcp/src/tools/*.ts`,
`packages/core/src/app/gate.ts` and `agent-keys`. Every name in R3 matches the code:

| R3 tool                | Written by                                                          |
| ---------------------- | ------------------------------------------------------------------- |
| `plan_change`          | UI (`apps/api/src/api/plans.ts`) and MCP (`apps/mcp/src/tools/plans.ts`) |
| `approve`, `reject`    | UI only (`plans.ts` `decide`, tool name = the decision)             |
| `apply_change.outcome` | the gate (`gate.ts` `finish`), for both surfaces                    |
| `backups.record_proof` | UI (`apps/api/src/api/backups.ts`)                                  |
| `agent_key.create`, `agent_key.revoke` | UI (`apps/api/src/api/agent-keys.ts`)               |

The UI audits plan decisions as `approve` and `reject`. The MCP surface has no approve or reject
tool (`apps/mcp/src/tools/plans.ts` says so: an approval exists only through the UI), so there is
no second spelling to map.

## D2. What the audit entries carry, and so what summaries can say

- `plan_change` entries have `target: { vmid }` only (no name) and `args.action`. The summary is
  therefore "Proposed reboot of vm:101", not the VM name; the data-model's fallback is the rule.
- `approve` and `reject` entries carry the plan's target (`adapter`, `node`, `vmid`, `name`) and
  `args: { planVersion }`, but no action. Summary: "Approved plan for vm-example-01" (the data-model
  example "Approved plan: reboot vm-example-01" needs the action, which the entry lacks).
- `apply_change.outcome` entries carry the plan's target and the outcome, no action. Summary:
  "Applied change on vm-example-01: failed".
- A later slice can add the action to those entries (or read the plan record) to match the examples.
- `agent_key.revoke` entries carry only `target.agentKeyId`; the summary names the key id.

## D3. `EventSource.list` returns an object, not an array

data-model.md sketches `list(...): Promise<TimelineEvent[]>`. The backup source can read some of its
configured sources and not others, and the spec asks for the unreachable one to be reported, not
dropped. `list` therefore returns `{ events, unreachable? }`; a source that throws is still reported
by the service under its own name. The wire contract (`TimelinePage`) is unchanged.

## D4. Phase 3 tests live in apps/server/test

T014 and T016 are in `apps/server/test/timeline.test.ts`, not under apps/api or apps/mcp: those
packages have no app-level harness, and every existing route and tool test (`review.test.ts`) runs
over `createApp` with the in-memory store. One file covers the API and the tool, so the two are
checked against the same events.

## D5. TimelineError is answered in `audited` and in `onError`

`audited` records a refused entry and answers a TimelineError with its registry code through
`sendError`, as it does for gate and Q&A refusals; `onError` has the same mapping for a timeline
error that escapes an unaudited path. `timeline` is added to `ApiServices`, `McpServices` and the
server's `AppServices`; `createApp` builds it from the audit and backup sources (no `AppDeps`
override). TASK-90's registry has not merged, so `list_timeline` is registered in `registerTools`.

## D6. `TimelineQueryInput` fields accept `undefined`

The phase-2 type was widened (`?: T | undefined`) so a parsed query (zod output) and the MCP tool's
arguments pass straight in under `exactOptionalPropertyTypes`. Type only; no behaviour changes.
