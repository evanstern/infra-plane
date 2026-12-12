---

number: 0046
title: Drill checks run in the guest through the guest agent
date: 2026-12-12
status: Accepted
tags: [architecture, ports, backup, restore, safety, secrets]
---

# ADR-0046: Drill checks run in the guest through the guest agent

## Context

ADR-0040 made a restore drill pass on three things: the target boots, the guest agent answers and
declared files are present. A VM that boots with an empty database or a dead app passes that.
Spec 067 (TASK-105) adds database and app checks.

The restored target has its network links down (ADR-0040, decision 4), so a check cannot connect to
it. The only channel is the guest agent. Credentials are the second constraint: ADR-0002 keeps secrets
out of the repository, and a database may need a password. The operator chose, on the decision card of
2026-12-12, checks that run as a local user inside the guest with no secret, and an opt-in secret
reference resolved at apply time.

## Decision

1. **`exec` is a capability of `DrillTargetPort`.** `capabilities().exec` is true when the adapter
   can run a command in the guest and read its exit code and output. `drill-proxmox` uses the guest
   agent's `exec` and `exec-status` calls; `drill-fake` scripts the results. Nothing is sent to the
   guest over the network. This extends decision 1 of ADR-0040 and does not change its other
   decisions.
2. **Three check kinds** run through it: `command` (an argv list, never a shell string), `http` (a
   URL on `localhost`, `127.0.0.1` or `[::1]` only, fetched with `curl`, else `wget`) and
   `database`. Each takes `required`, `retrySec`, `timeoutSec`, and where it applies `runAs`.
3. **Database engines are drivers in a registry** in `packages/core`, not code paths. A driver turns
   a check into an argv list and the name of its password variable, and its output is read as
   tab-separated rows. The first drivers are `postgres` (`psql`), `mysql` (`mysql`, also MariaDB) and
   `sqlite` (`sqlite3`). A new engine is a new entry; the `command` kind covers the rest. Adapters
   supply only `exec`, and share the drivers, so every adapter behaves the same.
4. **Credentials.** Default: no secret; `runAs` names a local user and the client logs in as it. Opt
   in with `secret: { env: "<VAR>" }`: the value is read from the infra-plane process environment
   when the plan is applied (the deployment fills the variable from the secret store), and the plan
   holds only the name. The value goes into one command's environment, under the driver's variable,
   and nowhere else: not the argv, a log, the audit, the proof, the evidence or an error. The
   guest agent's exec call has no environment field, so the Proxmox adapter starts `sh`, which
   reads the value from the call's input data and `exec`s the real argv. A reference unset at apply
   time fails that check, without running it.
5. **Retry and outcome.** A failing check is retried until `retrySec` (default 120, at most the
   subject's boot timeout); one attempt is limited by `timeoutSec` (default 30). A missing client
   is not retried. A failed required check fails the proof; a failed advisory check
   (`required: false`) is listed and the proof can pass. Every in-guest check is `not-run` when the
   guest agent does not answer.
6. **Output stays small and private.** A result's detail is one line. Evidence holds at most 1 KB per
   check, redacted, and a database check keeps only the row count and the first cell (200 characters).
7. **Configuration.** `IP_DRILLS_FILE` gains `checks` per subject and is schema-checked at startup;
   an error names the subject, the check's index and kind, and the docs section. Declared in-guest
   checks are refused at startup when the adapter lacks `exec`. The plan freezes the checks and its
   preview says how each one logs in.

## Consequences

- A drill proves the data is usable and the app answers, not only that the VM boots.
- The guest agent's exec right is broader than file reads. The token needs it on the drill VM range
  only; commands run as the agent's user, or `runAs`, so declared commands should only read.
- A secret exists in the infra-plane process environment and, for one command, in the guest. A
  restored guest is a copy of production and is destroyed after the drill, but anything inside it
  could log its own environment; the secret should be scoped to a read-only database role.
- `http` is limited to the guest itself, so a drill cannot be made to probe another host.
- The Proxmox adapter is proven against recorded fixtures only. A live drill needs the operator's
  go-ahead, as in ADR-0040.
- Service and archive subjects (TASK-106) and editing declarations in the app are not covered.

## References

- ADR-0002 (no site data), ADR-0005 (ports and adapters), ADR-0040 (restore-drill target port).
- `specs/067-drill-app-checks/spec.md`; `docs/restore-drills.md`.
