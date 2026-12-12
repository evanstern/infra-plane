# Deviations (spec 073)

None yet. Implementers append D1 onward.

## D1 - The terraform adapter depends on `packages/deploy-exec` (T004)

Plan allowed either a dependency on the spec 058 exec core or a shared copy. Chosen: depend on
`@infra-plane/deploy-exec` and use its `runArgv` (argument vector, process group, deadline) and
`buildEnv` (environment allowlist). A copy would fork the one place that decides how a child is
spawned and killed. `scripts/check-boundaries.mjs` gains an optional `extra` set on a pure-adapter
entry; `packages/iac-terraform` names `@infra-plane/deploy-exec` there and nothing else beyond core.
Redaction uses core's `createDeployRedactor` (values of the allowlisted env names), applied to
addresses and attribute names; stderr lines are dropped unread.

## D2 - `resource_drift` attribute names are derived (T004)

Terraform's `resource_drift` message does not list changed attribute names. The adapter takes names
from an explicit `attributes` / `changed_attributes` list when a tool gives one, else from the keys
whose `before` and `after` differ (compared, never copied). Sensitive markers
(`before_sensitive`, `after_sensitive`) turn the name into `(sensitive)`. Values are dropped inside
the adapter.

## D3 - Contracts split across two files (T001)

`IacWorkspaceFinding` and the last-check pointer live in `packages/contracts/src/iac-findings.ts`,
not `drift-checks.ts`, so `drift.ts` can carry `lastCheck` and `workspaces` on `DriftReport`
without an import cycle. `driftReportSchema` adds both as optional fields so existing readers keep
parsing. `IacWorkspaceFinding` also carries `detailsUnavailable` (R1: exit 2 with no parsed drift
lines), and `driftCheckSchema` an `error` field for a failed run.

## D4 - Port shape (T002)

`IacRunnerPort.describe()` lists the workspaces the runner serves (`{id, adapter}`), and
`checkDrift(workspace, deadline)` returns the finding; one runner instance serves many workspaces.
An unknown workspace throws `NotFound`; a check that cannot finish is a `failed` result with an
error word (ADR-0061).

## D5 - Reconcile needs a `redeploy` plan param, and the plan carries its requester in params (T006)

R4 says that when the declared revision equals the last deployed one and the stack still drifts, the
plan redeploys the same revision. The spec 058 stack family refuses that (`deploy.up_to_date`), so
`stack.deploy` gains an optional `params.redeploy: true` (deploy only, never rollback) that lets a
plan target the revision already deployed; without it the refusal stands, as before. The plan's
requester is the system actor (the gate's `requestedBy` has no free-text name), so the word
"drift.check" rides in `params.requester` (stored on the plan, at most 100 characters). Both are
optional keys of the existing `params` record; no contract schema changes.

## D6 - `JobContext.runId` (T006)

The scheduler gave a job no schedule run id, so a check could not link to its run (US1 acceptance 3).
`JobContext` gains an optional `runId`, set by the scheduler service for each run; no existing kind
reads it.

## D7 - Check records live in a ring, with public ids `drift-check:<n>` (T005)

The store has no delete, so `drift-check` records follow the `host-facts` ring pattern: 60 slots,
run number N written over slot N % 60. A check's id is `drift-check:<N>`, which resolves until its
slot is reused. `reconcile-setting` records are one per stack, id `reconcile-setting:<host>/<stack>`.

## D8 - Plan check-diff previews also lose literal secret assignments (T008)

The redaction test (FR-012) found that a runner's `check-diff` preview stored on a `stack.deploy`
plan was redacted for secret patterns and env values only, so a diff line such as a secret-named
assignment with a literal value stayed readable on the plan a reconcile proposes. The stack family
(`gate-stack.ts`, `runnerPreview`) now also applies `redactSecretAssignments`, as `compose-diff`
already did. The drift-check service applies the same two passes to the diff it stores.

## D9 - Evidence kind on the wire is a per-row `kind` (T007)

The surfaces file says `drift.detected` evidence "gains `evidence: ("stack"|"config")[]`". An Inbox
item already has an `evidence` array of rows, so the kinds ride on each row as an optional `kind`
(`stack` or `config`), and the item's rank reason names them. Other kinds' rows carry none.

## D10 - T007 golden change is the `get_drift` description only (T007)

`list_drift_checks` needs the drift-check service, which the server wires in T009, so the tools/list
goldens gain it there; T007 changes only the extended `get_drift` description in
`mcp-tools-list.drift.golden.json`.

## D11 - A GET on the reconcile path, for the stack page (T009)

The surfaces file names only `PUT /api/stacks/:host/:stack/reconcile`. The stack page must show the
effective value and its source before anyone presses the switch, so the same path also answers
`GET` with the `ReconcileView` (setting, effective, source). Operator session, audited as
`reconcile.get`; no new contract (`reconcileViewSchema` already exists). With no drift checks
configured both verbs answer 422 `unsupported`.

## D12 - The IaC file (T009)

`IP_IAC_FILE` accepts `workspaces` and `reconcile`, each defaulting to an empty list, but not both
empty. `adapter: "fake"` is allowed in a file (a workspace that is always in sync, for setting up
the rest of a deployment; refused when `NODE_ENV=production`) and takes no other key. A non-empty
`reconcile` needs deploy runners (`IP_DEPLOY_FILE`), because a reconcile plan is a deploy plan;
the error names `docs/drift-checks.md`. Workspaces alone need no desired-state source. One
`terraform` runner serves all `terraform` workspaces and one `fake` runner all `fake` ones.

## D13 - Composition: `deployRunners` on AppDeps (T009)

The drift-check service needs each stack's deploy runner (check mode), which the deploy wiring
builds with the gate. `buildDomainServices` now also returns `deployRunners`, and `AppDeps` gains
optional `deployRunners`, `driftChecks`, `reconciler` and `driftCheckJob` (built by `createApp`
when omitted, like the other services; start-up builds them first so the scheduler gets the job
kind). The job kind is offered whenever the service exists, that is when a desired-state source or
an IaC workspace is configured.

## D14 - The demo's config drift clears once the declared revision is deployed (T009)

Quickstart 4 says the next check shows the stack in sync after the plan is applied. The demo
runner's `check-diff` text was a constant, so a stack could never become clean. `FakeDeployRunnerSeed.previewText`
may now be a function of the request, and the demo runner answers an empty diff when a scheduled
check asks at the last demo revision (`revision` equal to `previousRevision`, `shop-rev-2` or
`proxy-rev-2`); a plan's own preview (two different revisions) keeps the scripted diff, so spec 058's
walk is unchanged. What the demo shows: the shop's config drift ends after the reconcile plan is
applied; its stack-drift finding (the cache the declaration omits) is a property of the fake
declared source and stays. The failing proxy runner shares the diff, so the demo has two stacks
with config drift (shop and proxy), not one as SC-001 says; the proxy's never clears because its
deploys fail.
