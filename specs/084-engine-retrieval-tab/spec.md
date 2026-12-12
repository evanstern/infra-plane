# Feature Specification: Retrieval tab — how answers use an engine

**Feature Branch**: `claude/project-thread-h5h0rm` (task TASK-138, card CE-3)

**Created**: 2026-12-12

**Status**: Draft

**Input**: TASK-138. Design: `docs/design/product/SPEC.md` §7.4 ("Retrieval"), card CE-3 in
`docs/design/context-engines/CARDS.md`, decision record
`docs/decisions/task-135-context-engines.md`. Builds on spec 082 (engine registry, engine page,
`engine` entity tabs, `engine-call` records) and spec 083 (Try a search). The answer-quality
evaluations are spec 068 (TASK-52, `packages/core/src/app/evals/`).

## Operator answers

None needed. The operator's rule for the tab (decision record): it says whether an engine earns
its place, and every number on it is counted by infra-plane from its own records, so it is the
same for Akashic, a thin MCP engine and an unreachable engine.

## Decisions this spec makes

- **D1. Check the record first (AC 1).** The plan records, against the code, which of these the
  stored `AnswerRecord` already holds per answer: the engine of each citation (spec 082 found
  `HandleEntry.source` does), the engines routed, timed out and failed (`sources.routed`,
  `timedOut`, `failed`), and the outcome of each citation's freshness check (stale, gone). For
  anything missing, this card adds it to the record from now on, and the tab's meta line says
  "Counting from <date>" for the figure that depends on it. Nothing is back-filled. In
  particular, if citation freshness is computed only when an answer is viewed and never stored,
  this card stores the newest check result per citation on the answer record when a check runs
  (one small patch, no new record type), and counts stale and gone from that.
- **D2. One read model in core.** `ContextEngineService.retrieval(engine, now)` computes the
  whole tab from the answer records of the last 14 days (paged through the store, as other
  reports do) and the `engine-call` records. It calls no engine (AC 5: a test uses an engine
  whose port throws on every call and asserts no call is made). Windows: the stat row is 7 days,
  the chart 14 days, both ending now, days split on the deployment's time zone (`IP_TIMEZONE`,
  as the scheduler uses).
- **D3. Stat row (six figures, 7 days).**
  1. **Share of answers that cite it**: answers in state `answered` with at least one citation
     from the engine ÷ answers in state `answered` (spec 082's denominator), as a percentage
     with the counts in the tooltip/text.
  2. **Citations**: citations whose handle came from the engine.
  3. **Stale**: of those, the ones whose newest check is stale.
  4. **Gone**: the ones whose newest check is gone.
  5. **Timeouts**: answers in which the engine was routed and timed out.
  6. **Latency**: median and p95 of the engine's answered searches from `engine-call` records
     (same figures as the Overview; reuse the code).
- **D4. Citations over time.** 14 bars, one per day, of citations from the engine, with a text
  equivalent (a visually hidden table, or a `<table>` under a disclosure, listing day and
  count). Drawn with the app's existing chart approach if there is one (grep for an existing
  bar chart, e.g. the backups or storage report); otherwise plain CSS bars from design tokens.
  No new chart dependency.
- **D5. Most cited from this engine.** Top 10 documents by citation count in 7 days: title (the
  handle's title), the cited version (newest one cited), count, and the newest freshness check
  as a `Citation` pill (reuse the existing Citation/Provenance pill family; "not checked" when
  none). Each row links to the newest answer that cited it.
- **D6. Evaluation.** From the latest eval run of each configured set (spec 068): the golden
  cases that expect this engine — a case whose `mustCite` has an entry of the form
  `<engine>:<item>` naming it. Shows: cases, passed, citation precision for those cases, last
  run time, and a link to Answer quality. No such case: an empty state that says to add a
  `mustCite` entry `<engine>:<item>` to a case in a set named in `IP_EVAL_SETS`, linking to
  the eval docs.
- **D7. Where it did not help.** Up to 20 answers in 7 days, newest first, where the engine was
  routed and not cited, with the reason: **no hit** (searched, answered, none of its hits
  cited), **not in time** (timed out), **failed** (failed), **not searched: unreachable**
  (configured, not routed, and the engine was unreachable at that time by spec 082 D3 rules
  applied to the calls before the answer; if that cannot be told, the reason reads "not
  searched"). Each row: the question (first 120 characters), the time, a link to the answer.
- **D8. Tab and API.** `GET /api/engines/:engine/retrieval` (session, audited as
  `engines.retrieval`, zod contract in `packages/contracts/src/engines.ts`). Tab entry
  `{ id: "retrieval", label: "Retrieval", path: "retrieval" }` after Overview in
  `ENTITY_TABS.engine`, route `estate.engines.$engine.retrieval.tsx`, always shown. The
  Overview's At a glance gains the line "Retrieval: cited in N% of answers this week" linking
  to the tab. At 390 px the stat row wraps to two columns and the tables stack with column
  labels.
- **D9. No engine text.** The tab shows titles, versions, counts and the operator's own
  questions; never document content. Nothing on it contains a URL or token of the engine.

## Acceptance criteria (mirror TASK-138's AC 1-5)

1. The plan states what the answer record holds; anything missing is added from this card on,
   and the tab says from when its figures count.
2. The stat row, the 14-day chart (with its text equivalent) and the most cited table match a
   count made directly on the store in a test with fixed answers (core test with a fixed clock
   and seeded answer records across engines, including one answer citing two engines).
3. "Where it did not help" lists questions with the reason and links to the answer.
4. Evaluation shows TASK-52's results filtered to cases that expect this engine, or the empty
   state.
5. The tab renders for an unreachable engine with no call made to the engine.

## Out of scope

Engine-side numbers (TASK-143), comparisons between engines, exporting the figures.
