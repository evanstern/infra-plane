# Tasks: Incidents and postmortem drafts

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-70, spec 066.
Commit as `TASK-70 T0xx: <summary>`. Tests first.

## Phase 1: Records, operations, alerts, Inbox, Timeline, drafts

- [x] T001 Tests: incident record and versions; declare from an alert group and from any Inbox item; suggestion threshold; auto-join on entity while open; alert.group suppression; incident.open item and actions; every operation operator-only with preview and inverse; Timeline kind and group; draft job with the fake model (citations, [inferred], template fallback when no model or on failure); filing through the fake knowledge store (URN, refuse, inverse); read tools in the default set
- [x] T002 Build: contracts, record type, service, operations, alert and Inbox integration, Timeline, draft job, filing, config `IP_INCIDENT_SUGGEST_AFTER_MINUTES` and `IP_INCIDENT_KNOWLEDGE_STORE`, goldens, ADR-0045, `docs/incidents.md`, `docs/deploy.md` rows

## Phase 2: Web

- [x] T003 Web tests, then build: incident page, Declare dialog from Inbox items, Acknowledge with note, notes, plan links, resolve, postmortem editor and File, Incident pills and gallery, Timeline group row
- [x] T004 e2e: declare from a suggested alert group, acknowledge, resolve, edit and file the draft in the demo
- [x] T005 Screenshots into `specs/066-incidents/screens/` (page light and dark, postmortem editor)
- [x] T006 `pnpm check` and record totals

## Totals (T006)

`pnpm check --continue`: 280 of 280 tasks successful (lint, boundaries, tokens, build, typecheck,
tests, eval:demo). Tests: contracts 423, core 2215 (5 skipped), ui 381, web 976, server 812, api 13,
llm-fake 39, knowledge-fake 5, knowledge-akashic 9. e2e against the demo stack (real Postgres, built
app): 190 passed, including `e2e/incidents.spec.ts`. Screenshots are in `screens/`.
