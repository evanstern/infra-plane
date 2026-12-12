# Surfaces: spec 055

## HTTP (session or agent key; read)

- `GET /api/dependencies?entity=<key>` → `{ entity, needs: Edge[], neededBy: Edge[], missing }`;
  400 `dependencies.bad_entity` for an unparseable key; 404 `dependencies.not_found` for an
  unknown entity.
- `GET /api/blast-radius?entity=<key>&action=<plan action>` → `BlastRadius` (action optional;
  default effect `unavailable`).
- `GET /api/map` → `DependencyGraph`.
- Existing `GET /api/plans/:id` gains optional `blastRadius`.
- Existing `PUT /api/services/:name` accepts `dependsOn`.

## Operations (ADR-0022)

- `get_dependencies { entity }` — read.
- `get_blast_radius { entity, action? }` — read.
- Both in the default agent set and chat base; offered when the hypervisor is configured.

## Web

- Plan page and plan block: "Blast radius" section (additions §4.6).
- Tabs: `dependencies` on stack and service (`entity-tabs.ts`), after Changes.
- `/estate/map` with `handle.view` and assist profile `estate.map`.
- Service edit form: "Depends on" rows.
