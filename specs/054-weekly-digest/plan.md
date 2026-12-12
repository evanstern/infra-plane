# Implementation Plan: Weekly ops digest

**Spec:** 054 · **Card:** TASK-58

## Summary

A record-only scheduler job that gathers the week's facts from existing services, optionally
summarizes them with citations through the LLM port, and stores an `agent-report` record shown
under Agents > Reports and on the Timeline.

## Design

- Contracts: `agent-report` schema (sections, facts with source refs, overview sentences with
  citations, period, model), report view and list views.
- Core: `app/reports/digest.ts` (gather per section through the timeline, plans, backups,
  health, coverage and agent-runs services), `app/reports/summarize.ts` (LLM port, drop uncited
  sentences), `app/reports/service.ts` (list, get, write now), scheduler job
  `jobs/digest-weekly.ts` added to `JOB_KINDS`, record type and startup check, timeline source
  for reports.
- API: `GET /api/agents/reports`, `GET /api/agents/reports/:id`, `POST /api/agents/reports`
  (write now). Audit `agent.report.*`.
- Web: Reports section on the Agents page (after Runs and Schedules), report page, suggested
  weekly schedule, Timeline row.

## Phases

1. Contracts, core, job, API (US1-US3).
2. Web, e2e, screens (US4, SC2).

## Gates

`pnpm check` (baseline store-postgres only), deny-list, MCP golden files unchanged, token check.
