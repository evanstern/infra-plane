# Scheduled drift checks, with opt-in reconcile

infra-plane notices drift without anyone running anything. A **drift check** is a scheduled job
that gathers three kinds of evidence and stores one record of the run:

- **Stack drift**: what each stack declares in your repository, what is on its host and what runs
  (the Drift report of [`desired-state.md`](desired-state.md), unchanged).
- **Config drift**: for a stack deployed by a runner that has a check mode (an `ansible` runner,
  see [`deploy-runners.md`](deploy-runners.md)), the runner's check-mode diff at the stack's last
  deployed revision. A non-empty diff is drift. A stack whose runner has no check mode, or that was
  never deployed from here, is listed as _not checked_, with the reason; that is not drift.
- **Infrastructure drift**: a refresh-only plan in each IaC workspace you configured
  ([`iac-runners.md`](iac-runners.md)).

A stack with stack or config drift is one `drift.detected` Inbox item; a drifted IaC workspace is
one `iac.drifted` item. For stacks you opt in, the check also **proposes a deploy plan**
(reconcile). The design is `specs/073-scheduled-drift/`; the walk-through with the demo is
`specs/073-scheduled-drift/quickstart.md`.

**A check never changes anything.** It reads, stores a record and raises Inbox items. Reconcile only
creates a plan through the gate, like any agent or person can; only an operator approves and
applies it. IaC drift is never reconciled.

This page is written to be followed step by step, by a person or by an AI setup flow.

## Turn it on

A drift check needs something to read: a desired-state source (`IP_DESIRED_STATE_FILE`), an IaC
workspace (`IP_IAC_FILE`), or both. With neither, the **Drift check** job kind is not offered.

## Schedule it

1. Open **Automation**, then **New schedule**.
2. Title it (for example "Drift check"), choose the job **Drift check**, and a cadence. Daily is a
   good start; the shortest cadence the scheduler allows is 5 minutes, but a check of many
   stacks or a slow IaC tool deserves hours, not minutes.
3. Create it, then press **Run now** once to see a first result without waiting.

The job takes no input. Each run is also one row in the schedule's recent runs, with a summary such
as "checked 3 stacks: 2 drifted, 1 with config drift; 2 IaC workspaces: 1 drifted, 0 failed;
1 plans proposed". A check that overlaps a deploy of a stack skips that stack for the run
(`deploying`). A source that fails never stops the run; the run fails only when every source it
read failed, and the earlier findings stay, with their time.

To use the schedule from an API: `POST /api/schedules` with `{ "title": "Drift check", "jobKind":
"drift.check", "cadence": { "kind": "every", "n": 1, "unit": "days" } }` (operator session).

## Read the result

- **Drift report** (Estate, Reports, Drift): **Last checked** with the time and a link to the run;
  a **Config** column per stack, with the check-mode diff when you expand a row; and an
  **Infrastructure** section listing each workspace.
- **A stack's Changes tab**: the latest **Config check** with its diff, under the declared-vs-running
  view.
- **Inbox**: `drift.detected` names the kinds of evidence (stack, config); `iac.drifted` lists the
  resources and attribute names.
- **API and agents**: `GET /api/drift-checks?limit=` (counts only) and `GET /api/drift-checks/<id>`
  (the run in full); `GET /api/drift` also carries `lastCheck` and `workspaces`. Agents read the same
  through `get_drift` and `list_drift_checks`. No operation lets an agent start a check, change a
  setting or apply anything.

Diffs are redacted (secret-looking values and the values of the runner's `env` variables are
replaced) and cut at 64 KiB. No secret and no attribute value is stored anywhere. The latest 60
runs are kept.

## Reconcile

Reconcile is **off** for every stack until you opt in. For an opted-in stack, a check that finds
**stack or config drift** proposes a `stack.deploy` plan to the **declared revision** (the one your
desired-state source holds now; when it equals the last deployed revision, the plan redeploys it to
restore what drifted on the host). The plan is a normal deploy plan: it carries the previews and the
blast radius, shows "via drift.check" on the plan page, and waits in the Inbox. **At most one open
plan per stack**: while a deploy plan for the stack is pending, approved or applying, a later check
proposes nothing new.

Stacks need a deploy runner for reconcile to propose anything (`IP_DEPLOY_FILE`,
[`deploy-runners.md`](deploy-runners.md)); a stack no runner serves is refused, and the run says so.

### In configuration

List the stacks in the IaC file's `reconcile` key, as `host/stack`:

```json
{
  "workspaces": [{ "id": "network", "adapter": "terraform", "root": "/srv/iac/network" }],
  "reconcile": ["docker-example-01/shop", "docker-example-01/proxy"]
}
```

A file that lists only `reconcile`, with no workspace, is valid. A key that is not `host/stack`, or a
`reconcile` list without deploy runners, refuses start-up, naming `IP_IAC_FILE`, the key and this
page.

### In the app

Open the stack's page (Estate, the stack, Overview): the **Reconcile** switch. Switching it on or
off records a setting that **wins over configuration**; the line under the switch says which applies:
"On by configuration", "On because an operator switched it on here", or "Off". Only an operator can
switch it; an agent cannot. The same through the API: `PUT /api/stacks/<host>/<stack>/reconcile`
with `{ "enabled": true }` (operator session with the CSRF token) answers the setting, the effective
value and its source (`setting`, `config` or `off`); `GET` on the same path reads it.

## Verify, step by step

1. **Schedule**: Automation lists the schedule; **Run now**; the run's summary starts with
   `checked N stacks`.
2. **Last checked**: the Drift report shows it, with an **Open the run** link, within a minute.
   `GET /api/drift-checks?limit=1` answers `outcome: "succeeded"`.
3. **Config drift**: for a stack served by an `ansible` runner with check mode, change something on
   the host out of band (or deploy an older revision), run the check, and expand the stack's row in
   the report: a diff. Its Changes tab shows the **Config check**. In the Inbox the stack's
   `drift.detected` item gains a **Config check** body.
4. **Infrastructure**: see the verify steps in [`iac-runners.md`](iac-runners.md).
5. **Reconcile**: switch the stack's **Reconcile** on, run the check twice. The Inbox holds exactly
   one pending `stack.deploy` plan for the stack; its page says "via drift.check". Approve and
   apply it as an operator; the next check shows the config **in sync**. Switch Reconcile off to
   stop proposals.
6. **No secret**: search the report, the run and the plan for a password, a token or an attribute
   value of your own: none appears.

## The demo

`IP_IAC=fake` with `IP_DESIRED_STATE=fake` and `IP_DEPLOY=fake` gives the quickstart: the three
seeded stack drifts, a config drift on the shop (and the proxy, whose deploys always fail), and an
IaC workspace `compute` drifted next to `network` in sync. After the shop's reconcile plan is
applied, its config check is in sync; its stack drift (the fake declared source omits a cache that
runs) stays, because the fake runtime does not change when the fake runner deploys.

## Error words

`timeout`, `not-installed`, `exit-error`, `unparseable` and `unreachable`, as described in
[`iac-runners.md`](iac-runners.md#concepts). A stack's config check can also be _not checked_
(a runner without check mode, no runner, never deployed, a deploy in progress) or _failed_ (the
runner's check mode could not run), each with a one-line reason.
