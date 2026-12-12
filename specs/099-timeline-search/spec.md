# Feature Specification: Timeline search and readable rows

**Feature branch:** `claude/project-thread-k8jklu` · **Card:** TASK-121 · **Spec:** 099
**Status:** Final (bug card; its acceptance criteria are the scope, W4-OC-1).

## Context

Live test 5 (2026-12-12): finding one named snapshot on the Timeline failed. Rows read
"Proposed snapshot of vm:<id>", "Approved plan for <name>", "Applied change on <name>: ok"; no
row shows the snapshot name and an applied change does not say which action ran. The Timeline
filters by window, entity, actor and kind, with no text search. Asked on the Timeline view,
the assistant got nothing: `list_timeline` refused the snapshot name as an entity. Rows show
an operator as a subject id.

## Design decisions

- **D1. Rows name the action and its main parameter.** Plan proposed, approved and applied
  summaries (`packages/core/src/app/timeline-audit.ts`) use the plan action's label and its
  main parameter, from one table keyed by plan action (snapshot name for snapshot create,
  rollback and delete; stack name for stack actions; package count for host patch; size for
  disk grow; and so on; an action without one shows only its label). Examples: "Proposed
  snapshot "pre-upgrade" of demo-web", "Approved snapshot "pre-upgrade" of demo-web",
  "Applied snapshot "pre-upgrade" on demo-web: ok". The entity shows its name, never a raw
  `vm:<id>`, when the name is known. Summaries stay under `TIMELINE_SUMMARY_MAX`.
- **D2. Searchable text.** `TimelineEvent` gains optional `params` (a flat string record of
  the plan's or operation's parameters, redacted as audit args are) so search can match it;
  the view does not render it beyond the summary.
- **D3. Text search.** `q` on `GET /api/timeline` and `list_timeline`: case-insensitive
  substring match over summary, entity key and name, and `params` values. Applied in the
  timeline service after merging source pages: the service keeps reading older pages until it
  fills `limit` or has scanned 2,000 events, and then returns what it has with a cursor and
  `searchedTo` (the oldest time scanned) so the UI can say "Searched back to …" and offer
  "Search further". Combines with every other filter.
- **D4. Assistant.** `list_timeline` takes `q`. When `entity` does not parse as an entity key,
  the tool's refusal names `q` as the way to search by a name. The Timeline view's assist
  profile mentions searching by name.
- **D5. Actor names.** An operator actor gains an optional `name`, set from the session's
  identity claims (`name`, else `preferred_username`) on new audit entries; an agent actor's
  row shows its agent key's label. A row shows the name when known, else the subject or key
  id as today. Old entries are unchanged.
- **D6. UI.** A search field on the Timeline filter bar (debounced, in the URL as `q`),
  the "Searched back to" note and "Search further" button.

## Acceptance criteria

1. A Timeline row for a plan or an applied change names the action and its main parameter,
   such as the snapshot name.
2. The Timeline has a text search that matches the summary, the entity and the parameters of
   an event.
3. The assistant on the Timeline view finds an event by a name inside its parameters.
4. A row shows the display name of the actor when one is known.
