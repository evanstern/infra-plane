# Feature Specification: Retrospective — lessons miner

**Spec:** 182 · **Card:** TASK-210 · **Created:** 2026-12-17 · **Status:** Ready

**Input:** spec 177 (retrospective runner, `RetrospectiveMiner`, `Finding`, `ProposalAction`,
wording, taint, filing, de-dup), ADR-0051 (knowledge capture: a lesson is written only after one
confirmation, with Undo), ADR-0127 (the guard only raises the bar). The miner interface must not
change except to add a `ProposalAction` kind.

## Outcome

When the same operation keeps fixing the same alert, the weekly retrospective proposes writing it
down as a lesson. Accepting opens the existing lesson capture, prefilled, so the operator still
reviews and confirms the exact entry.

## Decisions

- **D1. Miner** `packages/core/src/app/retrospective/miners/lessons.ts`, id `lessons`, enabled by
  listing it in `IP_RETRO_MINERS`.
- **D2. What counts as a fix.** In the window, an alert group (Inbox `alert.group`, spec 059) that
  became resolved within `IP_RETRO_LESSON_FIX_WINDOW_MIN` (default 60) minutes after a succeeded
  change operation (an applied plan or a succeeded `change`-class tool call) on the same target
  (the alert's subject VM, stack or host). The pair (alert rule/fingerprint without instance
  values, operation id with its target kind but not its id) is the pattern; the key is a hash of
  that pair.
- **D3. Threshold.** A pattern seen at least `IP_RETRO_LESSON_MIN_REPEATS` (default 3) times in the
  window, on at least one target, becomes a finding. Facts: alert rule name, operation id, repeat
  count, targets (names, max 10), median time to resolve, first and last seen. Evidence: the audit
  rows of each operation and of each alert resolution (`{seq, hash}`), capped at 20, newest first.
- **D4. Action.** New `ProposalAction` kind `lesson-draft`: `{ title, body, tags, citations: audit
  seqs }`, built by code from the facts with a fixed template ("When <alert> fires on <target
  kind>, <operation> resolved it <n> times (median <m> min)."). Accepting does NOT write the lesson:
  it opens the knowledge capture review for a lesson (spec 072 / ADR-0051) prefilled with that
  draft, attached to a new capture conversation stub or the Inbox item, where the operator edits
  and confirms; Undo works as for any lesson. If lesson capture isn't configured, the proposal is
  not filed and the run counts it as skipped (`lessons: capture-off`).
- **D5. Taint.** Tainted if any evidence turn is tainted (existing `ctx.turnTainted`); tainted
  proposals follow spec 177 D5 (Open before Accept).
- **D6. Docs.** `docs/retrospective/lessons.md` (what counts, config keys, example, how to
  verify); the retrospective docs page and help note list the miner.

## Success criteria

- **SC1.** Over a seeded window (store-memory) with the same restart resolving the same alert 3
  times, the miner proposes one lesson whose evidence cites those rows; 2 times proposes nothing.
  (AC #1)
- **SC2.** Accepting opens the lesson capture prefilled; confirming files the lesson through the
  existing flow (and only then); dismissing de-dups for 90 days per spec 177. (AC #2)
