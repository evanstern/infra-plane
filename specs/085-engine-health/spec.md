# Feature Specification: Engine health — reachability, the unreachable Inbox item, Changes tab

**Feature Branch**: `claude/project-thread-h5h0rm` (task TASK-139, card CE-4)

**Created**: 2026-12-12

**Status**: Draft

**Input**: TASK-139. Design: `docs/design/product/SPEC.md` §7.4 ("Health", "Changes", "An
unreachable engine"), card CE-4 in `docs/design/context-engines/CARDS.md`, decision record
`docs/decisions/task-135-context-engines.md` (operator call 4). Builds on specs 082 (engine
registry, `engine-call` records, derived state, tree flag), 083 (Try a search) and 084
(Retrieval). Uses the Inbox item-kind registry (spec 034, TASK-98:
`packages/core/src/app/inbox/kinds/`, web `components/inbox/register-bodies.ts`), the timeline
(spec 043, TASK-69: `packages/core/src/app/timeline*.ts`, `domain/timeline.ts`) and the entity
health view (spec 045, TASK-66).

## Operator answers

- **SPEC §17 Q14 — when an engine is unreachable or slow** (decision card, 2026-12-12 11:00Z):
  **unreachable after 3 failed searches in a row; it closes on the next search that answers.
  Slow when the median of its last 10 searches is over half its deadline. The item ranks This
  week. Both limits are settings.** (Spec 082 D3 already derives the state with these defaults.)
- **Operator call 4 (decision record):** an unreachable engine raises one Inbox item and takes
  the tree flag. Its page keeps showing what infra-plane's own records hold and marks what only
  the engine could report as unknown.

## Decisions this spec makes

- **D1. The limits are deployment settings.** `IP_ENGINE_UNREACHABLE_AFTER` (integer ≥ 1,
  default 3) and `IP_ENGINE_SLOW_FRACTION` (number in (0, 1], default 0.5) in the server's env
  schema, feeding spec 082's rules object. Invalid values fail startup with the config error
  style other variables use. Documented in `docs/deploy.md`'s settings table.
- **D2. Inbox item kind `engine.unreachable`.** Registered in the kind registry, group
  `this-week`. `collect` lists every engine whose derived state is `unreachable` and returns one
  item per engine (fingerprint = engine name, so it is exactly one and it closes itself when the
  state leaves `unreachable`, because collect no longer returns it). Entity: the engine
  (`engine:<name>`; extend the entity-key kinds with `engine`). Title: "<name> is not
  answering". Evidence (a web body component registered like the others): since when (the time
  of the first failed search of the current streak), failures in a row, the newest error code
  (the decorator's short code; never a message, URL, token or header), the last time it
  answered (or "not since infra-plane started recording"), and "Answers go on without it and say
  so on their Sources line." Next action: open the engine page. Spec 082 D7's "Needs you"
  column keeps reading other items only; the state pill already shows this one.
- **D3. The unreachable banner.** On the engine page, above Try a search on the Overview, when
  the state is `unreachable`: the same facts as the evidence, two controls — **Test the
  connection** (runs one `trySearch` with the fixed query "infra-plane connection test" through
  spec 083's API, so it is audited and recorded as an engine call, and shows the outcome and
  time in the banner) and **Open the Inbox item** (link). The Overview tab carries a compact
  flag pill while unreachable (the frame's tab flag mechanism).
- **D4. Capabilities while unreachable.** The capabilities table's pill reads **unknown** for
  each row, with the last known value in words ("last known: reported"), because only the engine
  can confirm them. The last known value is what `capabilities()` returned, which the adapter
  answers locally. Retrieval and (later) Settings render as usual.
- **D5. Health tab.** Tab `{ id: "health", label: "Health", path: "health" }` after Retrieval.
  **Reachability** card: a strip of 48 half-hours over the last 24 hours, each cell answered /
  slow / failed / no calls from that half-hour's `engine-call` records (a half-hour is failed if
  any search in it failed or timed out and none answered; slow if its median search is over the
  slow limit; answered otherwise; "no calls" when empty). A text equivalent lists the
  half-hours that were not "answered" and the counts. Below it, one row each for **search**,
  **fetch** and, when `capabilities().currentVersion` is true, **current version**: an `Engine`
  family pill for that call type's newest outcome, the age of the last call, calls and failures
  in 24 hours. An **Engine metrics** card says "This engine does not report metrics. The
  figures above are measured by infra-plane from outside." (no adapter reports `stats` before
  TASK-143). Note: the call ring holds 500 calls per engine (spec 082 deviation 1); if the 24
  hours reach past the oldest call, the strip says from when it counts.
- **D6. Changes tab.** Tab `{ id: "changes", label: "Changes", path: "changes" }` after Health,
  reusing the shared entity Changes component (`components/entity-changes.tsx`). A new timeline
  source `timeline-engines.ts` derives **state change events** from the `engine-call` records:
  "became unreachable" at the search that completed the streak, "answering again" at the first
  answered search after it, "became slow" / "no longer slow" likewise, each with the engine's
  entity key, so they appear on the engine's Changes tab and on `/timeline` (with a filter
  entry "Context engines" if the timeline has per-source filters). Audit entries whose target is
  an engine (spec 083's `engines.search` / `engines.fetch`) are not timeline events (they are
  reads). Plans that target an engine do not exist yet (TASK-141); the source maps the
  `engine:<name>` target already so they appear when they do.
- **D7. API.** `GET /api/engines/:engine/health` (session, audited as `engines.health`, zod
  contract) returns the strip, the per-call-type rows and the streak facts; the detail response
  (`GET /api/engines/:engine`) gains `unreachable: { since, failuresInRow, error, lastAnsweredAt
  } | null`. No URL, token or header anywhere (extend spec 082's assertion test).

## Acceptance criteria (mirror TASK-139's AC 1-5)

1. After the set limit, an engine whose searches fail shows unreachable in the list, the tree and
   its page, and exactly one `engine.unreachable` item exists for it; the item closes itself
   when a search answers (core test with a scripted port; e2e with the demo's scriptable engine
   if the demo fake source has a control to make it fail, else core/server tests only and say
   so).
2. The banner and the item's evidence name the first failure, the count in a row and the error
   code, with no endpoint credentials in either.
3. The Health tab's strip and rows are built only from recorded calls and have a text
   equivalent.
4. While unreachable, capabilities show as unknown with the last known value, and Retrieval
   still renders.
5. Engine state changes appear on the Changes tab and on the Timeline.

## Out of scope

Engine-side metrics (`stats`, TASK-143), notifications for the item beyond what alert routing
already does for inbox kinds, editing the limits in app (TASK-141 may move them in-app).
