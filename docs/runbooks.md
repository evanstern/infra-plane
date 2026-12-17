# Executable runbooks

A runbook is a Markdown document your context sources hold. infra-plane can run the steps you mark,
one at a time, record what each step did, and send every write through the usual plan gate. The
design is `specs/118-executable-runbooks/` and `docs/adr/0074-executable-runbooks.md`.

A runbook is found when its title or path contains the word `runbook` (`IP_RUNBOOK_MATCH`). The
Automation page lists them under Runbooks; an entity's Docs tab lists them too, with a Run button
beside each one that has runnable steps.

## Cell syntax

A runnable step is a fenced code block. The info string is `infra-plane`, then `tool=` and the
operation id, then an optional `title="..."`. The body is the tool's input as YAML (a JSON object
is valid YAML).

````markdown
```infra-plane tool=get_vm title="Read the VM"
vmid: "{{vmid}}"
```
````

Everything else in the document is prose. A block in another language (` ```bash `) is prose too
and never runs. A block that does not parse, that names no tool, or that names a tool a cell may
not run is shown as an invalid step with the reason and cannot run; the other steps still do.

## Parameters

Declare inputs in the first `infra-plane-params` block: a map of name to `description` and an
optional `default`.

````markdown
```infra-plane-params
entity:
  description: The VM, as vm:<id>
snapshot:
  description: Name of the snapshot to take
  default: before-change
```
````

A cell refers to a parameter as `{{name}}`. Substitution is text only, with no expressions. One
rule keeps integer fields usable: a value that is exactly one placeholder and resolves to a whole
number becomes that number, so `vmid: "{{vmid}}"` fills an integer field.

- `entity` and `vmid` need no declaration. The Run dialog fills `entity` with the entity you
  started from (for example `vm:101`), and `vmid` is derived from it when it has that form.
- A parameter with no default must have a value when the run starts. A placeholder no block
  declares makes its cell invalid.

## What a cell may run

Only infra-plane's own operations in the default tool set (the same read tools an agent key sees,
and `plan_change`). Not allowed: `apply_change` (a plan is applied on its plan page), operations
that only shape a display, operations outside the default set, and any shell or host command (a host command is a separate cell kind, see "Host command cells").

- A read operation runs on its own once the run has started (see Runs).
- A step that writes shows what it will do as soon as the run stops at it (fetching the preview
  changes nothing). Nothing happens until you press **Approve and run** (or **Approve only**). A
  step that proposes a plan then waits (`waiting-plan`) until the plan is applied, rejected or
  expired. Where the plan is not destructive you approve and run it in the step (ADR-0132); a
  destructive plan keeps its plan page.

## Host command cells

A step can run a shell command on a host (spec 119, ADR-0075, which amends ADR-0042 for this one
path). The info string is `infra-plane-sh`, then `host=` and the entity (`vm:<vmid>`,
`node:<name>`, or `{{entity}}`), then an optional `title="..."` and `timeout=<seconds>` (1 to 600,
default 60). The body is the command, run by `/bin/sh -c`, at most 4,000 characters.

````markdown
```infra-plane-sh host={{entity}} title="Check uptime" timeout=30
uptime
```
````

- **Quoting.** A `{{name}}` in the body is inserted single-quoted, so it is always one word to the
  shell and cannot add syntax. Do not put a placeholder inside quotes of your own.
- **Every command is a plan.** The step shows the host, account, timeout and exact text in place.
  **Approve and run** proposes the plan, approves it only if it is the one shown (same text, host
  and account), and applies it; each call is checked and audited on its own (ADR-0132). **Approve
  only** stops after the approval and shows "Approved. Nothing has run yet." with Run now. The plan
  page stays reachable from the step's fine print. The command runs once when
  applied; it is not retried, and a retry of the step makes a new plan. A command is not marked
  risky and takes no snapshot.
- **The account.** The command runs as the host's `runbook` account (Settings, Host access, or a
  `runbook` entry in the hosts file; `docs/host-hygiene.md`). A host without one refuses the step.
- **Output.** The exit code and both streams show on the step. Secrets are redacted and each
  stream is cut at 50,000 characters, marked when cut. Output is kept on a separate record, not on
  the plan or the audit entry.
- **The switch.** `IP_RUNBOOK_COMMANDS` is `ssh`, `fake` (demo only) or unset (`docs/deploy.md`).
  Unset, command cells show as off and cannot run.
- **Operators only.** An agent key cannot propose or apply one: `plan_change` and `POST /api/plans`
  refuse `host.command`.

### Approve a run's commands once

A runbook with two or more command cells offers a choice before the run starts: "Ask me at each
command" (the default) or "Show me both commands now and approve once" (ADR-0131). Choose the
second and press "Start the run": the page shows every command in full (the exact text with the
run's parameters filled in, the host, the account and the time limit) before anything runs. "Approve
these N commands" records one approval on the run, and "Ask me at each instead" keeps today's
behaviour.

- **Each command is still its own plan.** The run band says "You approved the N commands at
  HH:MM. They run when their step is reached." and offers "Run the approved commands". Your press
  proposes each covered command's plan; the gate approves it with via "runbook run" only when its
  fingerprint (text, host, account) is the one you were shown, and applies it. Each command has
  its own approval and apply audit entry, and the approval has one `runbook.run.approved` entry
  listing the fingerprints. A step's fine print says "Approved with the run" and links its plan.
- **Commands only.** A tool cell, and any destructive plan, is never covered; it asks at its step.
  A changed host record, account or text is not covered either: that step asks as usual.
- **Your press, your right.** Nothing is approved or applied in the background, an agent cannot
  approve or continue a run, and your right to approve is checked again for each plan.
- **A failure stops it.** A covered command that exits non-zero, times out or is refused ends the
  approval: the run stops at that step and says "Step K failed, so the approval for the rest of the
  commands has ended. The next commands ask you again."
- **It lapses** when the run finishes, and after the plan expiry window (`IP_PLAN_TTL_MINUTES`)
  from the approval.

## Runs

The page is a brief (the title, one line of step counts, the intro), one main button, and tabs:
Steps, About this runbook (the document's text, source, locator and version) and Earlier runs.
Starting a run ("Start the run") records which document version it is pinned to. Steps run in
order. The steps that only read run on their own, up to the next step that writes, and the run
stops there ("Step 2 of 4 is waiting for you"): open that step, review what it will do, and
confirm. After a step you confirm succeeds, the reads that follow run on their own again. There is
no button to run a step or to run to the next write. A failed step stops the run until you retry
it or skip it; a skip records your reason. A step that cannot run is recorded as skipped. When
every step is done or skipped the run is finished, and it shows on the Timeline as one item.

Pressing "Start the run" while the runbook has an open run asks "A run of this runbook is open:
step K of N waits for you. Continue it?" with "Continue the open run" first and "Start a new run"
second, so a second run is never started by accident.

Each step records its start and end, the operation and the input it ran with, a one-line summary,
the raw result (cut at 50,000 characters and marked when cut), or the refusal code and message,
the audit entry, and for a plan the plan and its final state. If the document changes while a run
is open, the run page says so and keeps its pinned steps; a new run uses the new version.

## Who can do what

An operator starts, runs and skips. Agent keys can read runbooks and runs (`runbook_list`,
`runbook_get`, `runbook_get_run`); an agent running a runbook is a later card.

## Later cell kinds

An agent step cell is named in ADR-0074 and not built.
