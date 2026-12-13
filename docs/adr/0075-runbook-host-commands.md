---

number: 0075
title: Runbook host commands, an operator-only exception to the no-arbitrary-command rule
date: 2026-12-12
status: Accepted
tags: [architecture, runbooks, gate, hosts, ssh]
---

# ADR-0075: Runbook host commands, an operator-only exception to the no-arbitrary-command rule

## Context

ADR-0074 left a host command cell named and not built. ADR-0042 says the host-actions port can
never run an arbitrary command: patching runs one fixed script under a narrow sudo rule. Runbooks
are written by people for people, and many steps are a command on a host. On the TASK-77 decision
card (2026-12-12 19:59Z) Evan picked "Tools plus host commands" over "Tools only".

## Decision

1. **A narrow exception.** This ADR amends ADR-0042 for this one path. ADR-0042 is not rewritten
   and still governs every other host action: patching, collection and drills keep their fixed
   scripts and their own ports.
2. **A separate port.** `HostCommandPort` runs `/bin/sh -c <text>` on a host and returns exit
   code, stdout and stderr. It is not a host action and is not reachable from any other adapter.
   `host-fake` and `host-ssh` implement it, with one contract suite for both.
3. **Only an operator's runbook run.** The plan action `host.command` is refused by `plan_change`
   and by `POST /api/plans`, so no agent tool and no assistant can create one, and the gate itself
   refuses a non-operator actor to plan or apply it. A cell kind `infra-plane-sh` in a runbook is
   the only way to propose one.
4. **Every command is an approved plan.** Running a step previews host, account, timeout and the
   exact text; confirming proposes a plan; the operator approves and applies it on its plan page,
   as for any write (ADR-0009). The plan fingerprint is the command's hash, so a changed command
   drifts. The command runs once and is never retried by the gate.
5. **A dedicated `runbook` account.** The host access record gains a `runbook` account beside
   hygiene, patch and drill, with its own user and key name. It carries no sudo rule from
   infra-plane; what it may do is what the host's owner grants that account. A host without one
   refuses the step, naming Settings, Host access.
6. **Quoting.** A substituted parameter is inserted single-quoted, so it is one word to the shell.
   An author does not quote a placeholder.
7. **Output.** Output is redacted by the secret-scan patterns, then cut at 50,000 characters per
   stream, and stored on a `host-command-run` record keyed by the plan id. Plans and audit entries
   never carry it.
8. **Switch.** `IP_RUNBOOK_COMMANDS` is `ssh`, `fake` (demo, refused in production) or unset. Unset
   means host command cells show as off and cannot run.

## Consequences

- Runbooks can carry the shell steps people already write, with a plan, an approval and an audit
  entry for each one.
- The exception is bounded: operator only, plan approved, one account, one switch, no agent path.
  The residual risk is what the `runbook` account can do on the host; host owners size it.
- A command is not marked risky and takes no safety snapshot; the plan says so.
- Output may still carry what the redaction patterns do not know; the account's reach is the limit.

## References

- Spec 119 (`specs/119-runbook-host-commands/`), spec 118.
- ADR-0074 (executable runbooks), ADR-0042 (host actions, no arbitrary command), ADR-0009,
  ADR-0029.
