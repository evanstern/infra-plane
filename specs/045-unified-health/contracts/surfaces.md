# Contract: health surfaces

Wire schemas in `packages/contracts/src/health.ts`. All reads audited.

## HTTP

| Route                              | Answer          | Audit tool      |
| ---------------------------------- | --------------- | --------------- |
| `GET /api/health/report`           | `HealthReport`  | `health.report` |
| `GET /api/health/entities/:key`    | `EntityHealth`  | `health.entity` |

No health source configured and no runtime: `GET /api/health/report` answers an empty report with
`sources: []` (the page then says nothing is monitored). New registry code: `health.bad_entity`
(400) for a malformed key.

## Operations (ADR-0022, effect read)

- `get_health_report { state?, findingsOnly? }`
- `get_entity_health { entity }`

## Web

- `/estate/reports/health`: two sections, "Checks" (by entity, worst first; filters by state and
  source) and "Checks that need attention" (findings), plus a sources line with read times.
- Health tab on node, VM and stack pages (TASK-97 tab registration), in SPEC §7.2 order: the
  entity's checks, its host metrics as three labelled numbers, its findings.
- Inbox kinds (TASK-98 registry): `check.down` (Cannot wait, next action: open the entity's
  Health tab) and `check.silent` (This week, next action: open the check in the report).
