# Feature Specification: Scheduled drift detection, with opt-in reconcile

**Feature Branch**: `claude/project-thread-ke5s57` (wave-3 runbook, lane C)

**Created**: 2026-12-12

**Status**: Draft

**Input**: Backlog TASK-60. "Drift is noticed without anyone running anything: scheduled checks
compare IaC, config management and each host against the repo and show the differences." Scope from
the design research feature map: IaC refresh-only plan, config-management check-mode diff, compose
file on host vs repo (D2); opt-in reconciliation per stack: detect, propose, approve, apply (D3).
New port: an IaC runner, shared with TASK-63. Open question (is reconcile in this slice) and the
first IaC runner were asked once on the W3-OC-1/OC-2 decision card. The operator answered on
2026-12-12 ("Terraform/OpenTofu, with reconcile"): a `terraform` CLI adapter whose binary is
`terraform` or `tofu`, and reconcile in this slice, opt-in per stack. Standing rule (2026-12-12,
TASK-104): such choices are configurable in the app and/or by config; here the reconcile opt-in is
set by config and can be switched per stack in the app (a stored setting layered over config).

## Context

Sources, in order of authority: the operator's standing rules (ADR-0026 runtime-neutral; 2026-12-12
flexibility rule: "more configuration with very good documentation to assist AI setup flows. More
adapters, and less assumptions."); W3-OC-1 to OC-5 (writes built against fakes; live runs need the
operator's go-ahead; nothing deploys to production); ADR-0009 (plan, approve, apply); ADR-0060 (the
deploy-runner port and the `stack` gate family); spec 047 (scheduler and job kinds), spec 056 (drift
service, desired-state sources, `drift.detected`), spec 058 (deploy runners, previews, stack plans);
`docs/design/product/SPEC.md` §6.2 (schedules on Agents), §7.3 (Inbox drift item), §14.2 (Drift
report).

Terms:

- **Drift check**: one scheduled run of the `drift.check` job kind. It gathers three kinds of
  evidence and stores one `drift-check` record:
  - **stack drift**: the spec 056 three-way join (declared, on host, running) for every stack;
  - **config drift**: for each stack whose deploy runner offers `check-diff` (spec 058), the
    runner's check-mode diff at the stack's last deployed revision; a non-empty diff is drift;
  - **IaC drift**: for each configured IaC workspace, a refresh-only plan from the IaC runner; any
    resource whose real state differs from the recorded state is drift.
- **IaC runner**: an adapter behind the new `iac-runner` port. It reads; it never applies in this
  slice (applying is TASK-63). Adapters: `terraform` (runs a configured binary, `terraform` or
  `tofu`, with `plan -refresh-only -detailed-exitcode -json`), `fake`.
- **IaC workspace**: a configured directory the runner plans in, with an id, the binary, optional
  var files and an environment allowlist (names only; values come from deployment config).
- **Reconcile**: for a stack opted in by config, a drift check that finds stack or config drift
  proposes a `stack.deploy` plan to the stack's declared revision (spec 058). The plan waits in the
  Inbox like any plan; only the operator approves and applies. One open reconcile plan per stack at
  a time. IaC drift is never reconciled here.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Drift found on a schedule (Priority: P1)

The operator adds a "Drift check" schedule on Agents (daily by default in the form). When it runs,
the Drift report shows when it last ran, and a drifted stack appears in the Inbox without anyone
opening the report.

**Acceptance**: (1) The job kind `drift.check` is offered in the schedule form when a desired-state
source is configured. (2) A run stores a `drift-check` record with per-stack and per-workspace
findings and the run's time. (3) The Drift report shows "Last checked" with the run time and a link
to the run. (4) A stack with stack or config drift has one `drift.detected` Inbox item; it names the
kinds of evidence found.

### User Story 2 - Config-management drift (Priority: P1)

For a stack deployed by a runner with check mode, the check shows the runner's diff at the last
deployed revision.

**Acceptance**: (1) A non-empty check-mode diff is a finding `config-changed` with the diff stored
(redacted, size-capped). (2) A runner without check mode, or a stack never deployed, is listed as
"not checked" with the reason; it is not drift. (3) The stack's Changes tab shows the latest
config diff.

### User Story 3 - IaC drift (Priority: P1)

The operator configures one or more IaC workspaces. The check runs a refresh-only plan in each and
lists resources whose real state differs.

**Acceptance**: (1) Each workspace shows in-sync, drifted (with resource addresses and the changed
attribute names, never values), or failed (with an error word). (2) The Drift report has an
"Infrastructure" section listing workspaces. (3) A drifted workspace has one `iac.drifted` Inbox
item. (4) Nothing is applied; the runner is never called with `apply`.

### User Story 4 - Opt-in reconcile (Priority: P2)

For a stack listed under `reconcile` in config, a check that finds stack or config drift proposes a
deploy plan to the declared revision.

**Acceptance**: (0) The opt-in comes from config (`reconcile[]`) and can be switched on or off per
stack on the stack page; the stored setting wins over config and the page says which applies.
(1) The plan is a normal `stack.deploy` plan with the spec 058 previews and the
spec 055 blast radius, created by the scheduler as requester "drift.check". (2) A second check while
that plan is open does not create another. (3) Stacks not opted in never get a plan. (4) Only the
operator approves and applies.

### User Story 5 - Configure and verify (Priority: P1)

An operator or an AI setup flow follows `docs/iac-runners.md` and `docs/drift-checks.md` to set up
workspaces and reconcile, and verifies with one command each.

**Acceptance**: (1) `IP_IAC_FILE` selects workspaces; `IP_IAC=fake` is the demo. (2) A bad file
refuses start-up naming the key and the doc page. (3) Every key has an example and a verify step.

### User Story 6 - Agents (Priority: P2)

Agents read the latest check through `get_drift` (extended with the last check and IaC
workspaces); they cannot start reconcile or apply.

### Edge Cases

- A check overlaps a deploy of the same stack: the stack is skipped as "deploying" for that run.
- A workspace plan exceeds its deadline: failed `timeout`, the run goes on.
- The IaC binary is missing: failed `not-installed`, start-up still succeeds.
- The plan output names sensitive attributes: values are never stored; only addresses and
  attribute names; attributes marked sensitive are named `(sensitive)`.
- Every source fails: the run fails, previous findings stay with their time.

## Requirements _(mandatory)_

- **FR-001**: A `drift.check` job kind (effect `record`) runs stack, config and IaC checks and
  stores one `drift-check` record per run.
- **FR-002**: Stack drift reuses the spec 056 drift service unchanged.
- **FR-003**: Config drift uses the deploy-runner `check-diff` preview at the last successful
  deployed revision; diffs are redacted (spec 058 redactor) and capped at 64 KiB per stack.
- **FR-004**: New `iac-runner` port with a contract suite; adapters `terraform` (binary
  configurable: `terraform` or `tofu`) and `fake`. The port has `describe()`, `checkDrift()`; no
  apply method in this slice.
- **FR-005**: The terraform adapter runs by argument vector with a deadline, an environment
  allowlist, `-input=false -no-color -lock=false -refresh-only -detailed-exitcode -json`, parses the
  JSON lines for `resource_drift` entries, and never stores attribute values.
- **FR-006**: Config `IP_IAC_FILE` (strict: `workspaces[]` with `id`, `adapter`, `root`, `binary`,
  `varFiles`, `env`, `timeoutSec`; and `reconcile[]` of `host/stack` keys) and `IP_IAC=fake`;
  errors name the key and the doc page.
- **FR-007a**: A per-stack reconcile setting (record `reconcile-setting`) is editable on the stack page
  by the operator only, layered over config; agents cannot change it.
- **FR-007**: Reconcile proposes at most one open `stack.deploy` plan per opted-in stack, to the
  declared revision, only when stack or config drift is found.
- **FR-008**: Inbox: `drift.detected` gains evidence kinds (stack, config); new kind `iac.drifted`.
- **FR-009**: Drift report: "Last checked", config diff per stack, an "Infrastructure" section;
  stack Changes tab shows the latest config diff.
- **FR-010**: `get_drift` returns the latest check summary and workspaces; new read operation
  `list_drift_checks`.
- **FR-011**: Docs: `docs/iac-runners.md` (per adapter: keys, example, verify) and
  `docs/drift-checks.md` (schedule, reconcile, verify).
- **FR-012**: No secret value in records, Inbox, API, logs or plans (redaction test).

## Success Criteria _(mandatory)_

- **SC-001**: In the demo, a scheduled check finds the three seeded drifts plus one config drift
  and one IaC drift, with no manual action.
- **SC-002**: A reconcile-enabled demo stack gets exactly one pending plan after two runs.
- **SC-003**: The redaction test finds no planted secret anywhere.
- **SC-004**: Configuring a workspace from the docs alone takes one file and one verify command.
