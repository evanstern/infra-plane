# Tasks: Incidents and postmortem drafts

**Input**: [spec.md](spec.md), [plan.md](plan.md). Task TASK-70, spec 066.
Commit as `TASK-70 T0xx: <summary>`. Tests first.

## Phase 1: Records, operations, alerts, Inbox, Timeline, drafts

- [ ] T001 Tests: incident record and versions; declare from an alert group and from any Inbox item; suggestion threshold; auto-join on entity while open; alert.group suppression; incident.open item and actions; every operation operator-only with preview and inverse; Timeline kind and group; draft job with the fake model (citations, [inferred], template fallback when no model or on failure); filing through the fake knowledge store (URN, refuse, inverse); read tools in the default set
- [ ] T002 Build: contracts, record type, service, operations, alert and Inbox integration, Timeline, draft job, filing, config `IP_INCIDENT_SUGGEST_AFTER_MINUTES` and `IP_INCIDENT_KNOWLEDGE_STORE`, goldens, ADR-0045, `docs/incidents.md`, `docs/deploy.md` rows

## Phase 2: Web

- [ ] T003 Web tests, then build: incident page, Declare dialog from Inbox items, Acknowledge with note, notes, plan links, resolve, postmortem editor and File, Incident pills and gallery, Timeline group row
- [ ] T004 e2e: declare from a suggested alert group, acknowledge, resolve, edit and file the draft in the demo
- [ ] T005 Screenshots into `specs/066-incidents/screens/` (page light and dark, postmortem editor)
- [ ] T006 `pnpm check` and record totals
