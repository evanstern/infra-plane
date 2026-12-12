# Feature Specification: Runbook host-command steps

**Feature branch:** `task-hostcells-local` · **Card:** TASK-148 · **Spec:** 119 · **ADR:** 0075
**Status:** Draft. Extends spec 118 (executable runbooks, ADR-0074). Amends ADR-0042 for this one
path only.

## Context

Spec 118 shipped runbook steps that run infra-plane's own tools. On the TASK-77 decision card
(2026-12-12) Evan picked "Tools plus host commands": a runbook step may also run a shell command
on a host over SSH host access, each one approved as a plan. ADR-0042 says the host-actions port
"can never run an arbitrary command"; ADR-0075 records the narrow exception made here.

## Design decisions

- **D1. Cell syntax.** A fenced block whose info string is `infra-plane-sh` followed by
  `host=<entity>` (`vm:<vmid>` or `node:<name>`, or `{{entity}}`) and optional `title="..."` and
  `timeout=<seconds>`. The body is the command text, run by `/bin/sh -c` on the host, at most
  4,000 characters. An invalid block is shown with its reason, as in spec 118 D1.
- **D2. Parameters.** `{{name}}` substitution works in the command body, but each substituted
  value is inserted shell-quoted (single quotes, embedded quotes escaped), so a parameter is always
  one word to the shell and can never inject syntax. In `host=` a value must parse as an entity key.
- **D3. A new port, not a new host action.** `HostCommandPort` (`packages/core/src/ports/
  host-command.ts`): `run(target, { command, timeoutMs }, deadline)` returns
  `{ exitCode, stdout, stderr, durationMs, truncated }`. Output is capped at 50,000 characters per
  stream. A non-zero exit is a result, not an error. Errors use the host error words. The
  host-actions port keeps its rule: it still has only `patch`. Adapters: `ssh` (in
  `packages/host-ssh`, reusing its connection code) and `fake` (demo: canned outputs keyed by
  command, a non-zero exit for a command containing `false`).
- **D4. Account.** Host access gains a fourth optional account per host, `runbook`
  (user + key source, as `patch` and `drill`), set in Settings › Host access and the hosts file.
  A host without a `runbook` account refuses a command cell with `unsupported` and the page says
  how to set one up. The app never uses the `read`, `patch` or `drill` account for a command.
- **D5. Switch.** `IP_RUNBOOK_COMMANDS` = `ssh` | `fake` | unset. Unset: command cells show as
  "host commands are off" and cannot run. `fake` is demo only and refused in production.
- **D6. Every command is a plan.** Running a command step creates a plan of a new action
  `host.command` (appended last to PLAN_ACTIONS). The plan page shows the host, the account
  name, the timeout and the exact command text after substitution. Applying the approved plan
  runs it once. There is no read-only shortcut: even `uptime` is approved. The step waits in
  `waiting-plan`, as spec 118 does.
- **D7. Recorded output.** The step records exit code, duration, stdout and stderr (redacted with
  the core secret-scan patterns, cut as D3), and the plan id. Exit code 0 is `succeeded`; any
  other exit is `failed` and stops the run until retry or skip (spec 118 D4). A retry makes a new
  plan.
- **D8. Who.** Only an operator, through a runbook run (runbook writes are operator-only, spec 118
  D7). There is no MCP tool for host commands; agents cannot run them.
- **D9. Audit.** The plan apply is audited with target `{ entity, account, runId, stepIndex }`
  and the command text in the arguments; output is not in the audit entry, only exit code and
  duration (output stays on the run record).
- **D10. Demo.** The demo runbook gains one command step on the demo VM used by spec 118 (stopped,
  node-b), with the fake adapter returning a fixed output.
- **D11. Live use.** The first command on a real host is run with Evan (live-testing thread).

## Success criteria

- **SC1** The parser reads `infra-plane-sh` blocks with host, title and timeout; values in the body
  are shell-quoted; a parameter holding `'; rm -rf /` arrives as one literal argument.
- **SC2** With `IP_RUNBOOK_COMMANDS` unset, or no `runbook` account on the host, the step cannot run
  and says why.
- **SC3** Running a command step creates a `host.command` plan showing host, account, timeout and
  the exact text; nothing runs before approval.
- **SC4** After approval the command runs once; exit 0 succeeds, non-zero fails and stops the run;
  output is recorded, redacted and cut.
- **SC5** Agents have no tool that runs a command; the host-actions port still exposes only
  `patch`.
- **SC6** Settings › Host access edits the `runbook` account like the others.
- **SC7** e2e: the demo runbook's command step goes through plan approval to a recorded output.
  Existing tests, goldens and contract suites pass; a contract suite covers both adapters.
- **SC8** docs/runbooks.md documents command cells, quoting, the account and the switch;
  docs/deploy.md documents `IP_RUNBOOK_COMMANDS`; docs/host-hygiene.md documents the account.
