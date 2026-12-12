---

number: 0060
title: Deploy-runner port and the stack action family
date: 2026-12-12
status: Accepted
tags: [architecture, ports, gate, deploy, safety]
---

# ADR-0060: Deploy-runner port and the stack action family

## Context

Spec 058 (TASK-59) lets the operator deploy a stack from infra-plane: the plan shows what will
change, apply streams the runner's events, and each deploy is recorded with a rollback. How a
stack is deployed differs by site (an Ansible playbook, a Compose command on the host, a script),
and ADR-0005 and the flexibility rule ("more configuration, more adapters, fewer assumptions")
forbid choosing one. ADR-0009 gates every write at the tool; ADR-0041 puts a safety snapshot in
front of a risky VM action, which does not apply to a stack. W2-OC-3: writes are built against
fakes and no live run happens without the operator's go-ahead.

## Decision

1. **A `DeployRunnerPort`.** `describe()` (id, kind, the previews it offers), `commandLine(req)`
   (what a deploy would run, secrets elided, for the plan's raw change), `preview(req, kind,
   deadline)` and `deploy(req, onEvent, deadline)`. A deploy that ran and failed is a result, not a
   throw. Adapters: `fake`, and `ansible`, `compose` and `script` over one argument-vector exec core.
2. **No shell.** A command is an argument vector; `{host}`, `{stack}`, `{revision}` and `{keyFile}`
   are substituted per element and a value that could pass for an option is refused. The child gets
   an allowlisted environment, runs in its own process group and is killed at its deadline.
3. **Previews are declared and shown whole.** `compose-diff` is made by the core from the
   desired-state source (declared files at the target revision against the last deployed one);
   `check-diff` and `dry-run` come from the runner. The plan carries each preview or why it failed,
   and a failed preview does not block approval.
4. **The desired-state port gains `revision` and `files`.** The `iac-dir` adapter names a git
   commit when its root is a checkout and serves old files with `git show` as an argument vector;
   otherwise it names a content hash and cannot serve history, so a rollback is refused with that
   reason.
5. **A `stack` gate family** (`stack.deploy`, `stack.rollback`). The fingerprint is the declared
   revision plus the images the stack runs; apply refuses on drift. Apply streams the runner's
   events, redacted, into the plan's task log and a `deploy` record. Only an operator applies a
   stack plan; an agent can plan one.
6. **Redaction.** Configured patterns and the values of the env vars a runner was given become
   `***` before an event is streamed or stored; compose diffs lose literal values of secret-named
   assignments.

## Consequences

- A site wires its own playbook through configuration; docs/deploy-runners.md says how.
- Rollback needs history: only a git-backed source can serve an old revision.
- No test runs a real runner; exec runners are tested with fixture scripts.
- A new record type, `deploy`, joins the routing table; the Timeline gains three event kinds and the
  Inbox one kind.

## References

ADR-0005, ADR-0009, ADR-0040, ADR-0041; specs/058-deploy-stack.
