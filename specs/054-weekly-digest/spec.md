# Feature Specification: Weekly ops digest

**Feature branch:** `claude/project-thread-k8jklu` · **Card:** TASK-58 · **Spec:** 054
**Status:** Draft. Who writes the digest (W2-OC-1) is on a decision card to the operator; this
draft follows the recommended answer (infra-plane's own scheduled job) and is revised if the
operator picks a scheduled agent run.

## Context

TASK-38 built the scheduler: schedules run job kinds from a registry that admits only `read` or
`record` effects. TASK-69 built the Timeline, TASK-98 the Inbox, TASK-5 backup proof, TASK-66
health and TASK-46 coverage. ADR-0011 makes "agent report" an infra-plane record type held in
its owning record store, never copied into a context engine. The product spec puts the digest on
the Agents page under Reports, with a Timeline row when one is written (SPEC §10, §14.4), and
asks for no design-system additions. SPEC §17 Q1 (the effect class of starting an agent run) is
still open, so no schedule starts an agent run in this card.

## Design decisions for this spec

- **D1. Storage (settled by ADR-0011).** A new record type `agent-report` (versioned schema in
  core): kind `weekly-digest`, period (start, end, time zone from `IP_TIMEZONE`), sections,
  citations, the model that summarized it (or none), created by the schedule's job. Stored in
  infra-plane's record store, append-only. Delivery beyond the app (notifier) is TASK-68's.
- **D2. Job kind `digest.weekly`.** Effect `record`, registered in `JOB_KINDS`. Input: optional
  period override and section toggles. It gathers facts through existing services only:
  - Changed: Timeline entries in the period (plans applied, snapshots, deploys, catalog edits).
  - Failed: failed plans and task logs, failed backups, failed agent runs.
  - Drifted: plans invalidated by drift, coverage gaps opened in the period.
  - Unverified: backup subjects without a verified newest backup or with a stale proof.
  - Health: checks that went down or silent and whether they recovered.
  Each fact keeps its source id (timeline entry, plan, backup subject, check), so every line
  in the digest cites at least one.
- **D3. Summary.** When an LLM provider is configured, a short overview paragraph per section is
  written by the LLM port from the gathered facts only, citing their handles like cited Q&A;
  a sentence citing no fact is dropped. Without a provider, or on an LLM failure, the digest is
  written without overviews and says so. The facts list is always the full record.
- **D4. Schedule.** A default schedule "Weekly digest" (Monday 07:00 in `IP_TIMEZONE`) is
  offered, not created: the Schedules section shows it as a suggestion the operator adds with
  one click. "Write now" runs it at once for the last seven days.
- **D5. Surfaces.** Agents page Reports section: digests newest first (period, counts per
  section, created). Report page `/agents/reports/:id`: the sections, overview with citation
  chips, the fact lists linking to their sources. A Timeline row "Weekly digest written" links
  the report. No new pill family.

## User stories

### US1: A digest is written on schedule (P1)
With the weekly schedule added, the job runs, stores a digest, a Timeline row appears and the
Reports section lists it.

### US2: Every line cites (P1)
Each fact links its source; each overview sentence carries citation chips; an uncited model
sentence is dropped.

### US3: No model, still a digest (P1)
With no LLM provider the digest has the facts and a note that overviews were skipped.

### US4: Write now (P2)
The operator writes a digest for the last seven days from the Reports section.

## Requirements

- R1 The job writes only its own report record (effect record); it changes nothing else.
- R2 Period boundaries use `IP_TIMEZONE`; facts are deduplicated by source id.
- R3 Bounded: at most 200 facts per section, with a "and N more" line linking the source page.
- R4 Contracts are zod schemas; shared error codes only. MCP golden files unchanged.

## Success criteria

- SC1 Core tests with fakes build a digest covering all five sections with citations.
- SC2 The e2e writes a digest with "Write now" and opens it from Reports and from the Timeline.

## Out of scope

Scheduled agent runs (§17 Q1), delivery by notifier (TASK-68), other report kinds, editing a
digest.
