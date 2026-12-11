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

## D7. R6 outcome: no Timeline link added to the top bar

research R6 allows the link "only if the shell lacks it". `apps/web/app/shell.tsx` does lack it,
but lane A owns the shell and the top bar and adds the Timeline link in TASK-97. This task does not
edit them. `/timeline` is registered and reachable by address until TASK-97 merges.

## D8. The window preset is a `window` address parameter

The contract lists `from`, `to`, `entity`, `kind`, `actor` for the page. A preset ("last hour",
"last 24 hours", "last 7 days", "all") written as an absolute `from` would go stale on reload and
make the default (7 days) show in every address. The page therefore carries `window=1h|24h|7d|all`
(7d is the default and is left out) and computes `from` when it asks the API. An explicit `from` or
`to` in the address is honoured and the window control then reads "Custom range". The API contract
is unchanged.

## D9. The list receives its first page; "Load older" fetches the rest

`TimelineList` takes `initial` (the first page for the current address) and `error`, loaded by the
route's `clientLoader` so a change of address reloads it and Back restores the earlier view. A 400
from the API is returned to the page as an error message (naming the bad filter) rather than thrown
to the error boundary. TASK-97's Changes tab supplies its own loader with `entity` fixed.

## D10. Gallery entity links

`TimelineRow` links `vm:<vmid>` entities (to `/estate/vms/<vmid>`) and, since TASK-97 merged,
`node:<name>` entities (to `/estate/nodes/<name>`); `service:` entities have no page and render as
plain mono text. `running` has no entry in the Outcome state
family, so the Step family's `running` pill is used; no new state or hue was added.

## D11. `list_timeline` is a registry operation (TASK-90 merged first)

D5 registered `list_timeline` in `registerTools` because TASK-90's registry had not merged. It has
now: the hand-registered tools in `apps/mcp/src/tools/` are gone and MCP tools are generated from
`packages/core/src/app/operations/`. `list_timeline` is re-expressed as the operation
`operations/timeline.ts` (effect `read`, the contract's `timelinePageSchema` as its output, the
same input and description, a `timeline.*` refusal surfaced through `refusalOf`) and is appended to
the registry and the default agent tool set (20 tools, was 19). `timeline` moves to
`OperationServices` (`McpServices` is now an alias of it). It needs no port feature, so `requires`
is unset: the timeline service is a core service, not a port capability. The tools-list golden and
the tool-set counts were updated; `timeline.test.ts` asserts the same things as before.

## D12. The Changes tab is always offered

Spec 032 D4 lets a layout loader list a tab only when the entity has content for it. The Changes
tab is always listed for VMs and nodes: every entity has a history, and the empty state offers a
wider window ("Show all time"), so hiding the tab on a quiet entity would hide the way to look
further back. It costs no extra read in the layout loader. Each tab route has its own
`clientLoader` with the entity fixed (`vm:<vmid>`, `node:<name>`); the window, kind and actor
filters ride the address as on `/timeline`.

## D13. Timeline is already inside the shell

The shell (spec 032) wraps every route in `root.tsx`, so `/timeline` needed no move under a layout;
only the Timeline section's `available` flag was turned on.

## D14. e2e step 6 pages through the API

Quickstart step 6 (more than 50 events, scroll to the end) would need 50 plans created in CI.
`e2e/timeline.spec.ts` instead pages `/api/timeline?limit=2` to the end and asserts no id repeats,
and clicks "Load older" in the browser when the stack holds enough events to show it.

## D15. The loader body moves out of the route module

`loadTimeline` and `TimelineLoad` were exported from `routes/timeline.tsx` and imported by the two
Changes routes. React Router's route-chunk splitting keeps a route file's non-route exports out of
its client chunk, so in the production build `/timeline` failed with "loadTimeline is not defined"
(the dev server hides this). They now live in `app/lib/timeline-load.ts`; behaviour is unchanged.
`apps/web/test/route-exports.test.ts` fails if anything under `app/` imports from a route module.
The entity-tabs e2e assertions now expect the Changes tab (D12) as the fourth VM tab.
