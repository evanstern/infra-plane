# Feature Specification: Desired vs actual

**Feature Branch**: `claude/project-thread-ke5s57` (runbook OC-1)

**Created**: 2026-12-12

**Status**: Draft

**Input**: User description: "Backlog TASK-48. A three-way view shows what the IaC repo declares,
what is on each host, and what is running. Documented facts that disagree with live state are
listed. Registry vs disk vs running reconciliation (B2). Doc-vs-reality diff (A3). New port: an
IaC-repo source that reads the desired-state declarations." Open question: how a realm declares
its service registry (W2-OC-1). Operator, 2026-12-12: "Assume we want this to work as flexibly as
possible. I'm leaning toward more configuration with very good documentation to assist AI setup
flows. More adapters, and less assumptions." This spec is written on the recommendation posted
that day (a desired-state port with several config-selected adapters, the first reading a repo
directory through a layout manifest); it merges only after the operator answers the card.

## Context

Sources, in order of authority: the operator's rules (ADR-0026 runtime-neutral; ADR-0028 catalog;
the 2026-12-12 flexibility rule above); ADR-0007 (live state wins); ADR-0022 (operations);
ADR-0025 (assist profiles); `docs/design/product/SPEC.md` §7.2 (Changes tab: three-way drift view;
Docs tab: facts that disagree with live state), §7.3 (Drift report), §15 (each slice ships its
state family, inbox kind, tab or report, operations and assist profile).

The problem: the operator's estate is declared in a repository (compose files per host and
stack), but nothing shows where the running estate has walked away from it: a stack started by
hand, a service removed from the repo but still running, an image bumped on the host and not in
the repo. Documents in the context engine also say things ("photos runs on VM 9001") that may no
longer be true.

Terms:

- **Desired-state source**: an adapter behind the new `desired-state` port that lists declared
  stacks: host, stack, and per unit (a compose service, a quadlet, a systemd unit) its name and
  image. Several sources can be configured at once; each has an id and a **role**: `declared`
  (what should run) or `on-host` (what is on the host's disk).
- **Layout manifest**: the `iac-dir` adapter's config: a root directory and one or more path
  patterns such as `services/{host}/{stack}/compose.yaml` (also `{host}` → runtime host name
  mapping when the repo's names differ). It makes no assumption about the repository's shape.
- **Unit**: the runtime-neutral name of one workload's definition (compose service name, unit
  name). The runtime port gains an optional `unit` per workload so running and declared can be
  matched.
- **Drift**: per stack, a list of findings, each one of `undeclared` (running, declared nowhere),
  `not-running` (declared, not running), `image-differs` (declared image ref differs from the
  running one), `unit-missing` / `unit-extra` (unit sets differ), `host-differs` (declared on
  one host, running on another), `on-host-differs` (on-host source disagrees with declared).
- **Fact disagreement**: a service catalog fact (placement, a declared image pin) that live state
  contradicts. Shown on the service's Docs tab.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - The Drift report (Priority: P1)

The operator opens `/estate/reports/drift`: one row per stack known to any source, with columns
Declared, On host (only when an on-host source is configured) and Running, each cell a Drift pill
(`in-sync`, `drifted`, `missing`, `unknown`), worst first. A row expands to its findings.

**Acceptance Scenarios**:

1. **Given** a stack declared in the repo and running with the same units and images, **Then** it
   is `in-sync`.
2. **Given** a running stack no source declares, **Then** it is `drifted` with an `undeclared`
   finding.
3. **Given** a declared stack not running, **Then** `not-running`.
4. **Given** a declared image `app:1.4` and a running `app:1.5`, **Then** `image-differs` naming
   both.
5. **Given** an unreadable source (missing directory, bad YAML), **Then** the report names the
   source and the file and still shows the rest (`unknown` for stacks only that source covered).

### User Story 2 - The stack's three-way view (Priority: P1)

The stack's Changes tab gains a "Declared vs running" section: per unit, declared image, on-host
image (when configured) and running image, with the findings.

### User Story 3 - Configuring sources (Priority: P1)

The operator (or an AI setup flow) configures sources in one file named by `IP_DESIRED_STATE_FILE`:
a list of `{ id, adapter, role, ... }`. `docs/desired-state.md` has a section per adapter with its
keys, a copy-paste example, and how to verify (the report's sources line and
`GET /api/drift` `sources`). A bad file fails startup naming the key and the doc.

### User Story 4 - Documented facts that disagree (Priority: P2)

On a service's Docs tab, "Disagrees with live state" lists catalog facts live state contradicts:
the placement's stack is not running on that host; a declared image pin differs from running.

### User Story 5 - Inbox and assistant (Priority: P2)

A drifted stack becomes an Inbox item `drift.detected` (This week) with the findings as evidence;
"Is anything drifted?" in Ask calls `get_drift`.

### Edge Cases

- The same stack declared by two `declared` sources with different contents: both are shown and
  the row gets `conflicting-declarations`.
- Compose files with `include`, `extends` or env interpolation: images with unresolved variables
  are compared by their literal text and the finding says "unresolved variable".
- A repo name and a runtime host name that differ: mapped by the manifest's `hosts` table.
- No runtime configured: Running column absent; the report lists declared stacks only.

## Requirements _(mandatory)_

- **FR-001**: Port `desired-state` (runtime-neutral) with `list(): DeclaredStack[]` and
  `describe(): { id, adapter, role }`, plus a contract suite.
- **FR-002**: Adapters: `iac-dir` (layout manifest over a directory; reads compose YAML; the
  directory may be a checkout the deployment keeps fresh), `catalog` (declared placement from the
  service catalog, no units), `fake` (demo and tests). More adapters (a git fetch, an Ansible
  inventory, an on-host reader over the host-access port from TASK-42) are later cards.
- **FR-003**: The runtime port's workload gains optional `unit` (string or null); the Docker
  adapter fills it from the compose service label; fake runtime fills it.
- **FR-004**: Core drift service: joins sources and runtime per stack (by host and stack name,
  through the manifest host map), produces findings and a per-column state; cached with the
  runtime's read time; never stored.
- **FR-005**: Drift family pills (`in-sync`, `drifted`, `missing`, `unknown`) per additions
  §1 conventions; token gate green.
- **FR-006**: `/estate/reports/drift` (US1), linked from the Estate reports row and the command bar's
  Reports; `handle.view`; assist profile `estate.drift`.
- **FR-007**: Stack Changes tab section (US2); service Docs tab disagreements (US4).
- **FR-008**: Operations `get_drift` (all stacks or one) — read; HTTP `GET /api/drift`,
  `GET /api/drift/:host/:stack`.
- **FR-009**: Inbox kind `drift.detected` through the `INBOX_KINDS` registry.
- **FR-010**: Config `IP_DESIRED_STATE_FILE` (JSON, zod-checked; errors name `docs/desired-state.md`);
  `IP_DESIRED_STATE=fake` for the demo.
- **FR-011**: `docs/desired-state.md`: one section per adapter (reads, keys, example, verify),
  written for AI setup flows; README; deploy.md row.
- **FR-012**: Read only. No write to any host or repository.

## Success Criteria _(mandatory)_

- **SC-001**: With the demo sources, every seeded drift kind shows on the report and nothing else.
- **SC-002**: A new adapter is added without changing core (contract suite is the gate).
- **SC-003**: Following `docs/desired-state.md` alone, a setup flow can configure the `iac-dir`
  adapter for a repo laid out as `services/{host}/{stack}/compose.yaml`.

## Assumptions

- Scheduled drift detection and alerting is TASK-60; this card reads on demand.
- Desired state from Ansible variables or templated compose is a later adapter.
