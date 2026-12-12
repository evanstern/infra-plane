# Implementation Plan: Provision a VM through IaC

**Spec**: `spec.md` · **Task**: TASK-63 · **ADR**: 0064 (IaC runner gains plan and apply behind the
gate; supersedes ADR-0061's read-only decision; lane C owns 0060-0069).

## Summary

The IaC runner port gains capability-flagged speculative plan, saved plan, apply and revision. A
provisioning profile (in the IaC file) turns a validated form into a rendered file and a cloud-init
preview; `vm_propose` opens a draft PR through the spec 072 forge-change port after a confirm card.
When the PR merges, an `iac.apply` gate plan (saved plan at the merge revision, fingerprinted)
applies it after the operator approves. Templates, storages and bridges come from the hypervisor
port for the form's pickers.

## Technical Context

TypeScript on Node. `iac-terraform` reuses `deploy-exec` (argv only, env allowlist, redaction,
process-group kill). Speculative plan: copy the workspace root to a temp dir (excluding `.terraform`
state caches only when configured), overlay the file, `init -input=false` when needed, `plan
-lock=false -input=false -json`. Saved plan: `plan -out=<file> -json` in the checkout, hash of the
plan file; apply: `apply -input=false -json <file>`; progress from JSON lines (`apply_start`,
`apply_complete`, `change_summary`). Revision: `git rev-parse HEAD` in the root when it is a
checkout, else unsupported. Hypervisor: Proxmox `qemu` list with `template=1`, `storage`, `network`
(bridges). Tests: vitest, fake tool scripts in temp dirs, the fake forge, the fake hypervisor;
contract suites; redaction; e2e on fakes.

## Constitution Check

- [x] I. No site data: profiles, templates, repos, paths are config; placeholders in examples.
- [x] II. Ports and adapters: extended runner and hypervisor ports with capability flags; fakes.
- [x] III. Gate writes: the PR is a confirm card; the apply is plan → approve → apply; nothing
  merges; real applies need the operator's go-ahead.
- [x] IV. Cite or abstain: the plan shown is the tool's own; errors named.
- [x] V. Vertical slice.

## Project Structure

```text
packages/contracts/src/provisioning.ts (profiles, fields, proposals, plan summaries, views); plans.ts (iac target, iac.apply)
packages/core/src/ports/iac-runner.ts (+ optional methods), hypervisor.ts (+ templates, storages, bridges); contract suites
packages/core/src/app/provisioning/ (render, escape, cloud-init, service, records, operations, gate family, inbox kind, job)
packages/iac-terraform, packages/iac-fake (speculative plan, plan, apply, revision)
packages/hypervisor-proxmox (or the existing adapter package), hypervisor fake (templates, storages, bridges)
apps/server: config (profiles in IP_IAC_FILE; demo profile), wiring, routes
apps/web: New VM form and preview, templates list, proposal evidence, apply preview
e2e/provisioning.spec.ts  docs/provisioning.md  docs/iac-runners.md
```

## Phases

1. Contracts, port extensions, contract suites, rendering and escaping. 2. Adapters (iac fake and
terraform; hypervisor templates, storages, bridges). 3. Core: service, operations, gate family,
records, Timeline, Inbox kind, job, redaction. 4. Server, config, API, demo. 5. Web. 6. E2E, docs.
