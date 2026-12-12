# Feature Specification: Service pages and the coverage matrix

**Feature Branch**: `claude/project-thread-ke5s57` (runbook OC-1)

**Created**: 2026-12-11

**Status**: Draft

**Input**: User description: "Backlog TASK-46. Every service has a page: purpose, ADRs, runbooks,
backup row, monitoring checks, secret names. A matrix shows every service against monitored,
backed up, restore-tested, documented, image-pinned and log-capped. 'Explain this thing' per
entity." Operator decisions (2026-12-11, Q6): per-service facts live behind a **service catalog
port** (option A); "For my purposes the port's adapter can simply write and read to/from Akashic."

## Context

Sources, in order of authority: the operator's Q6 answer above and the runtime-neutral rule
(ADR-0026); the decision record; accepted ADRs (ADR-0005, ADR-0007, ADR-0009, ADR-0011,
ADR-0022 to ADR-0026, ADR-0027); `docs/design/product/SPEC.md` §4, §7.1, §7.2, §7.3, §11.6;
`docs/design/design-system/additions-proposal.md` §1.2 (Coverage family) and §4.5 (coverage cell).

The problem it solves: infra-plane knows VMs, stacks, workloads, checks and backups, but not the
**service** the operator thinks in ("photos", "the shop"): what it is for, where it runs, what
documents describe it, and whether it is covered by monitoring, backups, restore tests, pinned
images and capped logs. The matrix answers "what is not covered?" across the estate at a glance.

Terms:

- **Service**: a named thing the operator runs, as declared in the **service catalog**. It is
  placed on one stack (and so a host and usually a VM), or on a host or VM directly.
- **Catalog entry**: a service's facts: name, display name, purpose, placement, document
  references, backup expectation, notes.
- **Service catalog port**: where catalog entries are read and written. The first adapter keeps
  them in the operator's context engine (Akashic) as curated knowledge entries; a file adapter
  serves tests and the demo. An IaC-repo file adapter can come later with no core change.
- **Coverage**: per service and column, one of `covered`, `gap`, `not-applicable` (Coverage
  family), or the column's own family (Check, Backup flag, Verification, Restore proof).

## User Scenarios & Testing _(mandatory)_

### User Story 1 - The coverage matrix (Priority: P1)

The operator opens Estate and sees every catalogued service as a row against the built columns:
Monitored, Backed up, Restore-tested, Documented, Image-pinned, Log-capped (and Needs you when the
Inbox is built). Each cell is one icon-only pill with its label in the accessible name and a
tooltip, linking to the tab that explains it. Below 700 px the matrix becomes the gaps list.

**Independent Test**: With the demo catalog (three services) and fake sources, open Estate: each
cell matches its source; a service with an unpinned image shows a gap under Image-pinned.

**Acceptance Scenarios**:

1. **Given** a service whose stack has a workload with no log cap, **Then** Log-capped is `gap`.
2. **Given** a service whose catalog entry says backups are not needed (with a reason), **Then**
   Backed up and Restore-tested are `not-applicable`, with the reason in the tooltip.
3. **Given** a service with no checks, **Then** Monitored is `gap`.
4. **Given** a column whose source is not configured (for example no runtime), **Then** the column
   is absent, not shown empty.
5. **Given** an empty catalog, **Then** Estate keeps today's node and VM list and offers "Add a
   service".
6. **Given** a narrow screen, **Then** each service is one row with only its gaps as labelled
   pills, or "covered".

---

### User Story 2 - A service page (Priority: P1)

Each service has a page in the entity frame with tabs in SPEC §7.2 order, each shown only when it
has content: Overview (purpose, placement, backup row, health checks, document links, recent
changes), Backups (the built subject page, when the service is a backup subject), Health (TASK-66),
Changes (the timeline filtered to the service and its stack), Logs (its stack's logs), Docs
(catalog references and documents the context engine returns for the service). The estate tree
shows services under their stack.

**Acceptance Scenarios**:

1. **Given** a service placed on a stack, **Then** its breadcrumb is realm / node / VM / stack /
   service and its top flag rolls up to the stack in the tree.
2. **Given** a service with no backup subject, **Then** no Backups tab shows.
3. **Given** a document reference that the context engine cannot resolve, **Then** the Docs tab
   lists it as "not found" and Documented is `gap`.

---

### User Story 3 - Edit a service's facts (Priority: P2)

From the Overview, "Edit facts" opens a form (purpose, placement, document references, backup
expectation, notes). Saving is a **record write** (ADR-0022 `record` class): it is audited and,
through the Akashic adapter, updates the service's catalog entry in Akashic. "Add a service" creates
an entry the same way. Delete is not offered in this card.

**Acceptance Scenarios**:

1. **Given** the operator saves a new purpose, **Then** the page shows it, the audit log has one
   entry, and the catalog adapter holds the new value.
2. **Given** two operators edit the same entry, **Then** the second save is refused as a conflict
   and shows the current value.
3. **Given** an agent key, **Then** it can read the catalog and propose nothing else; writing a
   catalog entry through MCP requires the operator (agents cannot write records in this card).

---

### User Story 4 - "Explain this" (Priority: P3)

On a service (and on stack and VM pages), "Explain <name>" asks the assistant about the entity
with the entity as context (SPEC §7.2: a suggestion in the assistant panel, not a panel of its
own). If the assistant panel (TASK-99) is not on main, the Overview links to Ask with the entity as
scope.

### Edge Cases

- A catalog entry whose placement names a stack that no runtime reports: the service shows
  "placement not found" and its runtime-derived columns are `gap` with that reason.
- Two entries with the same name: the adapter reports the conflict; neither is shown until fixed.
- The catalog source is unreachable: the matrix shows its last read with read time and a notice.
- Akashic stores free text: the adapter writes a fenced block it can parse back; an entry that does
  not parse is listed as "unreadable entry" with its id, never guessed at.

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: The core MUST define a runtime-neutral **service catalog port**: list entries, get an
  entry, put an entry with optimistic concurrency (version), and `capabilities()` (`write`).
  Recorded as ADR-0028.
- **FR-002**: An **Akashic adapter** MUST implement the port over Akashic's MCP knowledge tools:
  one curated knowledge entry per service, tagged for infra-plane's catalog, with an "about"
  relation to the matching Compose service resource when Akashic has one; reads parse the entry's
  structured block; writes create or update the entry. A **file adapter** MUST implement it for
  tests and the demo. Both pass one contract suite.
- **FR-003**: The catalog source and its credentials come from deployment configuration; the
  Akashic adapter reuses the Akashic connection settings already configured for Q&A.
- **FR-004**: A **coverage service** in core MUST compute each service's cells from the catalog,
  the workload runtime (image pinning: every image has a tag other than `latest`, or a digest; log
  cap: every workload has `logCap.maxBytes`), the health service (worst check state), the backup
  service (flags and verification, restore proof) and the Inbox (count) when present. A column
  whose source is absent is omitted.
- **FR-005**: Documented MUST be `covered` when the entry has at least one document reference that
  resolves, `gap` otherwise.
- **FR-006**: Catalog writes MUST be record writes: operator only, audited, version-checked.
- **FR-007**: Read operations (`list_services`, `get_service`, `get_coverage`) and the record
  operation `update_service` (operator only) MUST be registry operations (ADR-0022).
- **FR-008**: The web product MUST show the matrix at `/estate` (Coverage family per additions
  §1.2, coverage cell per §4.5, gaps list below 700 px), the Service page at
  `/estate/services/:service` with its tabs, services in the estate tree, and the edit form.
- **FR-009**: "Explain <name>" MUST be offered per SPEC §7.2 as above.
- **FR-010**: Secret names are out of scope (TASK-44); the Secrets tab is absent.

### Key Entities

- **Catalog entry**: name (key, `[a-z0-9-]+`), displayName, purpose, placement (`{ stack?:
  "<host>/<stack>", host?, vmid? }`), docs (`{ title, ref }[]` where ref is a URL or an Akashic
  id), backup (`{ expected: "subject", subject } | { expected: "none", reason }`), notes, version,
  updatedAt, updatedBy.
- **Coverage row**: service, cells by column, worst gap count.

## Success Criteria _(mandatory)_

- **SC-001**: The operator can name every uncovered service in one look at Estate.
- **SC-002**: Every cell links to the place that explains it, in one click.
- **SC-003**: The matrix with 60 services shows within 2 seconds on the demo stack.
- **SC-004**: Replacing the Akashic adapter with a file adapter changes no file outside the
  adapter packages and the composition root.

## Assumptions

- Expiry and In sync columns are absent until TASK-41 and TASK-48.
- The Hygiene and Updates reports are not built; their column headings link to the service page's
  tab instead.
- Writing to the operator's real Akashic from a live test needs the operator's go-ahead; tests use
  a fake MCP server.
