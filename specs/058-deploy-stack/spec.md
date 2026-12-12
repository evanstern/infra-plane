# Feature Specification: Deploy a stack, with streamed events and history

**Feature Branch**: `claude/project-thread-ke5s57` (runbook OC-1)

**Created**: 2026-12-12

**Status**: Draft

**Input**: User description: "Backlog TASK-59. The operator deploys a stack through the gate: the
plan shows what will change, apply streams the runner's events, and each deploy is recorded with a
rollback to the previous version. One-click deploy through the realm's deploy playbook, with
streamed runner events (D1). Deploy history with rollback (D8). New port: a config-management
runner port and an ansible-runner adapter." Open question (what the plan step shows) answered by
the operator on 2026-12-12 ("Yes, all four"): a deploy-runner port with config-selected runners
(ansible-runner, compose, script); each runner declares the previews it can make (compose diff,
check-mode diff, dry run) and the plan shows every one it offers. Tests run against a fake runner;
no live deploy without the operator's go-ahead (W2-OC-3).

## Context

Sources, in order of authority: the operator's answer and standing rules (ADR-0026 runtime-neutral;
2026-12-12 flexibility rule: "more configuration with very good documentation to assist AI setup
flows. More adapters, and less assumptions."); W2-OC-3 (writes built against fakes; any live run
needs the operator's go-ahead); ADR-0009 (plan, approve, apply), ADR-0011, ADR-0022, ADR-0025;
spec 044 (workload plans, gate families), spec 055 (blast radius on plans), spec 056 (desired-state
sources and revisions); `docs/design/product/SPEC.md` §3 (Deploy), §7.2 (Changes tab: deploy history
with rollback), §14 (Stack: Deploy action).

Terms:

- **Deploy runner**: an adapter behind the new `deploy-runner` port that deploys one stack at a
  revision. Runners: `ansible` (runs a configured playbook with configured variables; check mode
  via `--check --diff`), `compose` (runs a compose command for the stack's directory on the host
  through a configured command transport), `script` (runs a configured command with templated
  arguments; optional dry-run arguments), `fake`.
- **Revision**: what is deployed: a source revision id from the desired-state source (a git commit
  when the iac-dir root is a git checkout, else a content hash of the stack's files).
- **Preview**: what a plan shows before approval: `compose-diff` (declared files at the target
  revision against the last deployed revision), `check-diff` (runner's check mode), `dry-run`
  (runner's dry-run output). A runner declares which it supports; the plan carries each preview it
  produced, or why one failed.
- **Deploy**: a stored record per applied deploy: stack, revision, previous revision, runner,
  outcome, times, event count, the plan id. Rollback is a new deploy plan targeting the previous
  successful revision.
- **Runner event**: one streamed line or structured event (task start, task ok, changed, failed)
  carried through the existing task-log stream.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Plan a deploy (Priority: P1)

On a stack page the operator presses Deploy. A plan is made for the latest declared revision: its
page shows the revision pair (deployed → target), each preview the runner offers, the blast radius
(spec 055), and the raw change (the exact runner command, secrets elided).

**Acceptance Scenarios**:

1. **Given** the fake runner offering compose-diff and check-diff, **Then** the plan shows both.
2. **Given** a runner whose check mode fails, **Then** the plan shows the failure in place of that
   preview and stays approvable (the operator decides), with the failure in the raw change section.
3. **Given** the deployed revision already equals the target, **Then** Deploy says "Up to date" and
   makes no plan.
4. **Given** no runner configured for the stack, **Then** the Deploy action is absent and the stack
   page says which config key would enable it.

### User Story 2 - Apply with streamed events (Priority: P1)

After approval, Apply streams the runner's events into the plan page's task log as they happen;
the outcome is recorded as a Deploy and as Timeline events.

**Acceptance Scenarios**:

1. **Given** an apply, **Then** events appear in order while it runs and the final line names the
   outcome.
2. **Given** a runner failure, **Then** the deploy is `failed`, the Inbox shows `deploy.failed`
   (Cannot wait) with the last events as evidence, and the plan page offers rollback.
3. **Given** a plan whose stack changed after planning (new declared revision or a running image
   differs), **Then** apply refuses with the drift error (ADR-0009) and asks for a new plan.

### User Story 3 - History and rollback (Priority: P1)

The stack's Changes tab lists deploys (revision, runner, outcome, who, when). Each successful one
that is not current offers "Roll back to this", which makes a rollback plan (same previews, target
= that revision).

**Acceptance Scenarios**:

1. **Given** two successful deploys, **Then** the older offers rollback; approving and applying it
   records a deploy of kind rollback.
2. **Given** a source that cannot serve an old revision (not a git checkout), **Then** rollback is
   shown disabled with the reason.

### User Story 4 - Configure runners (Priority: P1)

One file named by `IP_DEPLOY_FILE` lists runners and which stacks each serves (globs over
`<host>/<stack>`), their commands, variables and previews. `docs/deploy-runners.md` documents each
runner (what it runs, keys, example, how to verify with a dry run against the fake, security
notes). A bad file fails startup naming the key and the doc.

### User Story 5 - Agents and the assistant (Priority: P2)

`plan_change` accepts `stack.deploy` and `stack.rollback`; an agent can plan, never apply
(TASK-89 rule). "Deploy shop" in chat drafts the plan block (spec 040) with its previews.

### Edge Cases

- Two deploy plans for one stack: the second's apply refuses after the first applies (drift).
- A runner that emits no structured events: raw lines are streamed as events of kind `line`.
- Secrets in runner output: lines matching configured redaction patterns and any value of an env
  var the runner was given are replaced by `***` before streaming and storage.
- Long deploys: apply keeps streaming past the HTTP request; the plan page reattaches on reload.

## Requirements _(mandatory)_

- **FR-001**: Port `deploy-runner`: `describe()` (id, kind, previews offered), `preview(stack,
  revision, kind)`, `deploy(stack, revision, onEvent, deadline)`; contract suite.
- **FR-002**: Adapters: `fake` (scripted events, failures, previews), `ansible` (command, playbook,
  inventory, extra-vars template with `{host}`, `{stack}`, `{revision}`; check mode; JSON event
  callback when available, else lines), `compose` (command template run through a configured
  transport: local shell or an SSH command line; previews: compose-diff only), `script` (command and
  args templates; optional dry-run args). Commands run with an argument vector, never a shell string.
- **FR-003**: The desired-state port (spec 056) gains `revision(stack)` and `files(stack,
  revision)` (iac-dir: git-backed when the root is a checkout); compose-diff is computed in core
  from them.
- **FR-004**: Gate family `stack` with actions `stack.deploy` and `stack.rollback`; target `{ kind:
  "stack", host, stack, revision, previousRevision }`; fingerprint = declared revision + running
  images; previews and blast radius stored on the plan; apply streams through the task log.
- **FR-005**: Stored record type `deploy` (record store) with the fields in Terms; Timeline source
  emits deploy started, succeeded, failed.
- **FR-006**: Redaction per Edge Cases before streaming, storage and model context.
- **FR-007**: Web: Deploy action on the stack header (only when a runner serves the stack); plan page
  previews (diff view for compose-diff and check-diff, text for dry-run); deploy history on the
  stack's Changes tab with rollback; Inbox kind `deploy.failed` with evidence body.
- **FR-008**: Operations: `plan_change` gains the two stack actions; `list_deploys { host, stack }`
  (read). HTTP: `GET /api/deploys?stack=<host>/<stack>`.
- **FR-009**: Config `IP_DEPLOY_FILE` (JSON, zod-checked; errors name `docs/deploy-runners.md`);
  `IP_DEPLOY=fake` for the demo. Runner credentials (SSH keys, tokens) come from deployment
  configuration named by the file (`keyFile`, `tokenEnv`), never the repo.
- **FR-010**: `docs/deploy-runners.md`, one section per runner, plus how to wire the operator's
  own playbook (as an example with placeholders), written for AI setup flows; README; deploy.md.
- **FR-011**: No test or CI step runs a real runner against a real host. A live run needs the
  operator's go-ahead (W2-OC-3).

## Success Criteria _(mandatory)_

- **SC-001**: In the demo, deploy, apply, history and rollback walk end to end on the fake runner.
- **SC-002**: No configured secret value appears in streamed events, stored deploys or model
  context (redaction test).
- **SC-003**: Following `docs/deploy-runners.md` alone, a setup flow can configure the ansible
  runner for a playbook that takes the stack as a variable.
