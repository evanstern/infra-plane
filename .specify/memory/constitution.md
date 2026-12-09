<!--
Sync Impact Report
- Version change: template (unversioned) → 1.0.0 (initial ratification)
- Principles defined:
  I. No Site-Specific or Personal Data
  II. Ports and Adapters
  III. Gate Every Write at the Tool
  IV. Cite or Abstain
  V. Vertical Slices, Done in Full
- Added sections: Decision Records; Development Workflow; Governance
- Removed sections: none (template placeholders replaced)
- Templates:
  ✅ .specify/templates/plan-template.md — Constitution Check lists the five gates
  ✅ .specify/templates/tasks-template.md — tests note names the constitution-mandated tests
  ✅ .specify/templates/spec-template.md — reviewed; no change needed
  ✅ .specify/templates/checklist-template.md — reviewed; no change needed
- Follow-up: Principle IV cites ADR-0010 (citation strategy), written next under TASK-1.
-->

# infra-plane Constitution

## Core Principles

### I. No Site-Specific or Personal Data

- The repository MUST NOT contain personal data or site-specific values: real hostnames,
  IP addresses, people's names, credentials, inventory or notes.
- Site-specific values MUST come from deployment configuration or from the knowledge sources
  the system reads at run time.
- Examples, fixtures and tests MUST use placeholders (`example.internal`, RFC 5737 addresses).

Rationale: the project is public and meant for adoption by other sites (ADR-0002).

### II. Ports and Adapters

- Core modules MUST NOT import a vendor SDK or speak a vendor protocol. External systems are
  reached only through adapters that implement a port the core defines.
- Every port MUST have a contract test suite. Every adapter MUST pass it before merge.
- Every port MUST expose `capabilities()`. The core MUST degrade gracefully when an adapter
  lacks an optional capability.
- No feature MAY depend on one vendor's model or product to function. A vendor-specific
  capability MAY only improve a feature that already works without it.

Rationale: no lock-in to any LLM vendor, context engine, agent runtime or infrastructure
back end (ADR-0005, ADR-0006, ADR-0008).

### III. Gate Every Write at the Tool

- Every write action MUST be exposed as a pair: `plan_change` (validates, changes nothing,
  returns a plan id) and `apply_change` (accepts only an operator-approved plan id, once).
- Approval MUST be recorded in infra-plane with the approver and the time.
- Plans MUST expire, and MUST be invalidated when the target's state drifts before apply.
- Every tool call MUST be written to the audit log with the caller's key, the arguments,
  the plan id and the outcome.

Rationale: one gate covers every caller — the UI, any agent runtime, any MCP client
(ADR-0009).

### IV. Cite or Abstain

- The knowledge layer MUST query sources in place and MUST NOT copy source content into its
  own store. A per-adapter pointer index (embeddings, ids, hashes) is the only exception.
- Every factual claim in an answer MUST cite an app-owned handle (`[S1]`, `[S2]`, …) that maps
  to a source, an item id, a reference to the original at a version, and the cited text.
- Citations MUST pass validation:
  1. The handle was supplied to the model in this turn (before display).
  2. Any quoted text matches the chunk (before display).
  3. The chunk supports the claim (in the background, on every answer).

  Results MUST be visible to the user.
- When no retrieved source supports an answer, the system MUST say so instead of answering
  uncited.

Rationale: answers about infrastructure are acted on, so their grounding must be checkable
(ADR-0007, ADR-0010).

### V. Vertical Slices, Done in Full

- A feature MUST be delivered as one slice: one Backlog.md task, one Spec Kit spec,
  one pull request.
- A slice MUST be complete when merged. That includes UI, API, MCP tools, write actions behind
  Principle III, audit, contract tests and documentation.
- Read-only stubs MUST NOT be merged as a stand-in for a later write path.

Rationale: depth at every step; the hardest design work is never deferred (ADR-0004).

## Decision Records

- Architecture decisions MUST be recorded as ADRs in `docs/adr/` (ADR-0001).
- An accepted ADR MUST NOT be rewritten. A change of decision MUST be a new ADR that
  supersedes it, with the old ADR's status updated.
- A spec or plan that conflicts with an accepted ADR MUST either comply or propose a
  superseding ADR in the same pull request.

## Development Workflow

- All branch work MUST happen in a git worktree under `.worktrees/<name>`, cut from
  `origin/main`. The root checkout MUST stay on `main`, clean and fast-forwarded.
- Work MUST be tracked on the Backlog.md board. Files under `backlog/` MUST be changed only
  through the `backlog` CLI or MCP tools.
- Features MUST be specified with Spec Kit under `specs/NNN-<feature>/` before implementation.
- Procedural prose (runbooks, specs, task descriptions, acceptance criteria) MUST use
  simplified technical English: one instruction per sentence, imperative and active voice,
  about 20 words at most, one name per concept.

## Governance

- This constitution supersedes other project practice. Where `AGENTS.md` and this document
  disagree, this document wins and `AGENTS.md` MUST be corrected.
- Amendments MUST be made by pull request. Each amendment MUST bump the version:
  - MAJOR: a principle is removed or redefined incompatibly.
  - MINOR: a principle or section is added or materially expanded.
  - PATCH: a clarification or wording fix.
- An amendment that changes a decision recorded in an ADR MUST include a superseding ADR.
- Every plan MUST pass the Constitution Check in `plan-template.md`. Every pull request review
  MUST confirm compliance. A justified exception MUST be recorded in the plan's Complexity
  Tracking table.

**Version**: 1.0.0 | **Ratified**: 2026-12-08 | **Last Amended**: 2026-12-08
