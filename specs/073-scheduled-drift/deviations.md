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
