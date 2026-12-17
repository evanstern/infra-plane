# Feature Specification: Retrospective — memory miner

**Spec:** 185 · **Card:** TASK-212 · **Created:** 2026-12-17 · **Status:** Ready

**Input:** spec 177 (retrospective runner, `RetrospectiveMiner`, `Finding`, `ProposalAction`,
wording, taint, filing, de-dup), specs 182–184 (sibling miners and their action kinds), spec 179 /
ADR-0134 (memory wiki: `MemoryPort`, pending/accepted, always confirm, proposer kind `miner`,
provenance with audit seqs and taint), ADR-0051 (one confirmation with Undo), ADR-0127 (guard only
raises the bar). The miner interface must not change except to add a `ProposalAction` kind.

## Outcome

The weekly retrospective notices stable facts in the audit log, such as how the operator usually
runs an operation, which operations they keep declining, and when routine work happens. It files
each one as a **pending** memory note that cites the audit rows it rests on. Nothing reaches memory
as accepted: the operator confirms each note once, and a tainted note needs Open first.

## Decisions

- **D1. Miner.** `packages/core/src/app/retrospective/miners/memory.ts`, id `memory`, enabled by
  listing it in `IP_RETRO_MINERS`. When memory is off (`IP_MEMORY` unset) the miner's findings are
  not filed and the run counts them as skipped (`memory: memory-off`), as spec 182 does for
  capture-off.
- **D2. What it finds (code-built, three patterns).** All counts are within the window. Only
  operator-initiated rows count (an agent or schedule doing the same thing is not a preference).
  - **(a) Usual input.** For one operation id, an input field holds the same value in at least
    `IP_RETRO_MEMORY_MIN_REPEATS` (default 4) succeeded operations, on at least 2 different days,
    and in at least 80 % of that operation's runs. Only scalar values: booleans, numbers, enum
    values, and strings of at most 40 characters with no newline. Fields that the existing
    redaction rule treats as secret (`packages/core/src/domain/redact.ts`) and values already
    redacted in the row are never used. Fact: "When running <operation>, <field> is <value>
    (<n> of <m> runs)."
  - **(b) Repeated decline.** The operator rejected or withdrew a plan for the same operation on the
    same target at least `IP_RETRO_MEMORY_DECLINE_MIN` (default 3) times, with no approved plan for
    that pair in the window. Fact: "<operation> on <target> was declined <n> times."
    Policy refusals are not declines; those belong to the policy-hint miner (spec 184).
  - **(c) Routine time.** The same operation on the same target succeeded at least
    `IP_RETRO_MEMORY_ROUTINE_MIN` (default 3) times in the same local weekday and hour bucket
    (± 1 hour). This pattern needs `IP_RETRO_WINDOW_DAYS` ≥ 21; with a shorter window it is off,
    and the docs say so. Fact: "<operation> on <target> usually runs on <weekday> around
    <hh>:00."
  - The key is a hash of (pattern, operation id, field or target, value or bucket). Evidence is the
    audit rows `{seq, hash}`, capped at 20, newest first.
- **D3. Action and filing.** New `ProposalAction` kind `memory-note`: `{ title, body, tags }`.
  The runner's wording (spec 177 D4) supplies title and body from the facts only. Tags are
  `retro`, the pattern name, and `retro-key:<key>`. Filing a `memory-note` proposal calls the
  memory service's propose path with proposer `{ kind: "miner", id: "memory" }`, provenance
  `auditSeqs` = the evidence, `tainted` = the finding's taint, and the guard screen at stage
  `memory` (spec 179 D4). The pending note's id is the proposal's `resultId`. The proposal's Accept
  and Dismiss on the review page are the note's Accept and Drop, with the same confirmation,
  Undo and taint rules (spec 179 D5). Deciding in either place shows in both: the proposal view
  reads its state from the note. The note's own `memory.proposed` Inbox item is still filed as usual.
- **D4. De-dup.** Besides spec 177 D6, a finding is not filed when an accepted or pending note
  already carries its `retro-key:<key>` tag, or when a note with that tag was dropped within 90 days.
- **D5. Taint.** A finding is tainted if any evidence row was in a tainted turn (`ctx.turnTainted`),
  if a string value in pattern (a) came from a tainted turn, or if the wording was flagged. A
  tainted note shows "Needs your review", and Accept appears only after Open (spec 179 D5). A
  blocked wording files the note blocked, so Drop is the only choice.
- **D6. Docs.** `docs/retrospective/memory.md`: what each pattern counts, config keys, a copy-paste
  example, and how to verify. The retrospective docs page, the memory README and the help notes
  list the miner. Placeholders only (vm 900, demo-web).

## Success criteria

- **SC1.** Over a seeded window (store-memory, memory-fake): pattern (a) with 4 runs on 2 days
  files one pending note whose provenance cites those rows; 3 runs, or all on one day, files
  nothing. Patterns (b) and (c) behave the same way at their thresholds. A secret-named field never
  produces a note. (AC #1)
- **SC2.** A finding whose evidence includes a tainted turn files a pending, tainted note. That
  note can't be accepted without Open, through the API or the review page. No path in the miner or
  runner calls `accept`, which a test asserts. (AC #2)
- **SC3.** With memory off, the run records `memory: memory-off` and files nothing. A dropped note's
  key is not proposed again for 90 days.

## Out of scope

Facts mined from conversation text (only structured audit rows are used); auto-accept; embedding
search over notes.
