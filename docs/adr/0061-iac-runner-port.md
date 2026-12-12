---

number: 0061
title: IaC-runner port, read only
date: 2026-12-12
status: Accepted (partly superseded by 0064)
tags: [architecture, ports, drift, iac, safety]
---

# ADR-0061: IaC-runner port, read only

## Context

Spec 073 (TASK-60) finds drift on a schedule: besides stacks and their config management, it asks an
infrastructure-as-code tool whether the real world still matches its recorded state. Which tool
differs by site (Terraform, OpenTofu, and others later), and ADR-0005 and the flexibility rule
("more configuration, more adapters, fewer assumptions") forbid choosing one. The operator chose
Terraform/OpenTofu for the first adapter (2026-12-12). Applying IaC changes belongs to a later
slice (TASK-63) and ADR-0009 puts every write behind the gate.

## Decision

1. **An `IacRunnerPort` with two methods.** `describe()` (id, kind, the workspaces it serves) and
   `checkDrift(workspace, deadline)`. There is no apply method on the port: no core code path can
   reach one, and a later slice that applies adds its own port or method behind the gate with its
   own ADR.
2. **Findings are names, never values.** A finding holds a resource address, an action and
   attribute names; an attribute marked sensitive is named `(sensitive)`. A tool's `before` and
   `after` values are dropped in the adapter and never cross the port.
3. **A check that cannot finish is a result.** Failure carries one error word (`timeout`,
   `not-installed`, `exit-error`, `unparseable`, `unreachable`). Only a past deadline or an unknown
   workspace throws, so one broken workspace never stops a run.
4. **The `terraform` adapter runs a configured binary** (`terraform` or `tofu`) by argument vector
   with `-input=false -no-color -lock=false -refresh-only -detailed-exitcode -json`, an environment
   allowlist and a deadline, through the spec 058 exec core (`packages/deploy-exec`). `-lock=false`
   because a read must not block an operator's apply. Exit 0 is in sync, 2 is drift, anything else
   is `exit-error`.
5. **A `fake` adapter** serves the demo and the contract suite.

## Consequences

- A site wires its workspaces through configuration; docs/iac-runners.md says how.
- Credentials the provider needs come from the deployment environment through the allowlist; their
  values are redacted from anything the adapter keeps.
- A shared exec core means the terraform adapter depends on the deploy-exec package (spec 073 D1).
- Reconcile never covers IaC drift; only the operator acts on an `iac.drifted` item.

## References

ADR-0005, ADR-0009, ADR-0060; specs/073-scheduled-drift.
