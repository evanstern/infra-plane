---

number: 0064
title: IaC runner plans and applies behind the gate
date: 2026-12-12
status: Accepted
tags: [architecture, ports, iac, gate, provisioning, safety]
---

# ADR-0064: IaC runner plans and applies behind the gate

## Context

ADR-0061 made the IaC-runner port read only: `describe()` and `checkDrift()`, no apply method, so no
core code path could reach one. It said applying belongs to a later slice, behind the gate, with its
own ADR. Spec 076 (TASK-63) is that slice: a form produces an IaC change as a draft pull request and
shows its plan; after the operator merges it, an apply plan through the gate runs it. The operator
chose "draft PR, then apply by plan" on 2026-12-12. ADR-0009 puts every write behind plan, approve,
apply; ADR-0051 and spec 072 give the confirm card and the forge-change port; ADR-0005 and the
flexibility rule ("more configuration, more adapters, fewer assumptions") forbid assuming a tool, a
provider or a module.

## Decision

1. **Supersedes ADR-0061 decision 1 only.** The port gains optional, capability-flagged methods:
   `speculativePlan(workspace, overlay, deadline)`, `plan(workspace, deadline)`, `discard(handle)`,
   `apply(handle, deadline, onProgress)` and `revision(workspace, since?)`. `describe()` adds
   `capabilities: { plan, apply, revision }`; a method is present exactly when its capability is true.
   Decisions 2 to 5 of ADR-0061 (names, not values; a failed run is a result; argument-vector
   execution with an environment allowlist; a fake adapter) stand and apply to the new methods too.
2. **Only the gate applies.** `apply` is called from one place, the `iac.apply` step of the `iac`
   action family. A read path never reaches it. Applying needs an operator: an agent may plan, never
   apply, and never opens a proposal.
3. **A speculative plan never touches the checkout or the state lock.** The adapter plans a temp
   copy of the workspace with the overlay files added and runs with `-lock=false`. A saved plan is a
   plan of the real checkout, kept as a file in a private directory (mode 0700) that only the adapter
   reads; the handle carries an id, the plan's SHA-256 and an expiry, never a path or content. The
   file is deleted after apply, on `discard` and at expiry. It is never stored in a record, because
   a saved plan can hold sensitive values.
4. **Apply runs the saved plan exactly.** The `iac.apply` fingerprint is the plan hash plus the
   repository revision plus the per-target counter. The gate refuses on drift; the tool also refuses
   a plan whose state moved (mapped to `stale`). A plan that destroys or replaces anything is risky
   and needs a typed reason.
5. **The checkout must contain the merge revision.** `revision(workspace, since)` says where the
   checkout is and whether it contains the proposal's merge commit; when it does not, the plan is
   refused `iac.behind` naming both revisions. Keeping the checkout current is the deployment's job
   (docs/iac-runners.md); infra-plane never pulls or merges.
6. **Progress is names and counts.** The adapter turns the tool's JSON lines into progress events
   (`start`, `complete`, `error`, `summary`) with an address, an action and counts; everything is
   redacted with the environment values it holds.
7. **Provisioning profiles.** A profile in the IaC file says how a form becomes a file: workspace,
   repository, path pattern, a template file with `{{field}}` placeholders (no logic), fields and
   their bounds. Values are escaped for the template's format. Nothing about a provider or a module is
   assumed.
8. **The hypervisor port gains read-only pickers.** `listTemplates` (with clone lineage when the
   hypervisor reports it), `listStorages` and `listBridges`, behind capability flags.

## Consequences

- A real apply on the hypervisor needs the operator's go-ahead; tests and the demo use fake tool
  scripts and the fakes.
- Both `terraform` and `tofu` are driven by the one adapter (binary setting).
- ADR-0061's status says it is partly superseded; its read-side decisions remain in force.
- A runner without the capabilities keeps working for drift; the provisioning surfaces report it as
  unavailable (`iac.apply_unsupported`).

## References

ADR-0005, ADR-0009, ADR-0051, ADR-0060, ADR-0061; specs/073-scheduled-drift, specs/076-provision-via-iac.
