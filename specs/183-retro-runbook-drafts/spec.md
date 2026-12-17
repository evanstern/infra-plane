# Feature Specification: Retrospective — runbook-draft miner

**Spec:** 183 · **Card:** TASK-211 · **Created:** 2026-12-17 · **Status:** Ready

**Input:** spec 177 (retrospective runner and miner interface), spec 182 (lessons miner, built
first on the same files), ADR-0074 (executable runbooks: Markdown with tool cells, held by context
sources), ADR-0051 and spec 072 (knowledge capture "Runbook change": a draft pull request on the
forge, after one confirmation). The miner interface must not change except to add a
`ProposalAction` kind.

## Outcome

When an operator runs the same sequence of operations by hand again and again, the weekly
retrospective proposes a draft runbook with that sequence as cells. Accepting opens the existing
"Runbook change" capture prefilled, which ends in a draft pull request the operator reviews.

## Decisions

- **D1. Miner** `miners/runbook-drafts.ts`, id `runbook-drafts`, enabled via `IP_RETRO_MINERS`.
- **D2. Sessions.** Group the window's succeeded operator-initiated operations (audit rows with an
  operator actor, outcome succeeded, operations from the registry; not agent or schedule runs) into
  sessions per operator: a gap over `IP_RETRO_RUNBOOK_GAP_MIN` (default 30) minutes starts a new
  session. Read-only operations are kept only between two change operations.
- **D3. Repeated-sequence detector.** A sequence is the ordered list of operation ids with
  argument *shapes* (argument names and target kind, not values). Find contiguous subsequences of
  length `IP_RETRO_RUNBOOK_MIN_LEN` (default 3) to 8 that occur in at least
  `IP_RETRO_RUNBOOK_MIN_COUNT` (default 3) distinct sessions; keep the longest non-overlapping
  ones (prefer longer, then more frequent). Pure function `findRepeatedSequences(sessions, opts)`
  with unit tests. Key = hash of the sequence. A sequence already covered by an existing runbook
  (every op appears as a cell in the same order in a runbook the runbook service lists) is skipped.
- **D4. Facts and evidence.** Facts: the op ids in order, count, operators (ids), targets seen (max
  10), example argument values from the most recent occurrence with secret-looking values removed.
  Evidence: the audit rows of up to 3 occurrences (newest first), max 20 rows.
- **D5. Action.** New `ProposalAction` kind `runbook-draft`: `{ path (suggested
  `runbooks/<slug>.md`), title, markdown }`. The markdown is built by code: a title, a one-line
  purpose placeholder for the operator to write, and one cell per operation in the ADR-0074 cell
  syntax with the example arguments as parameters to fill. Accepting opens the knowledge capture
  "Runbook change" review prefilled (repository picker, the path, the new file's content, a PR
  title and description citing the audit rows); the operator edits and confirms, which opens a
  draft pull request through the existing flow. If runbook capture isn't configured, the finding is
  skipped (`runbook-drafts: capture-off`).
- **D6. Taint and docs.** Taint as spec 177 D5. Docs: `docs/retrospective/runbook-drafts.md`;
  retrospective docs page and help note list the miner.

## Success criteria

- **SC1.** The detector finds a 3-step sequence repeated in 3 sessions and ignores it at 2, honours
  the configured length and count, and skips one an existing runbook already covers. (AC #1)
- **SC2.** Accepting opens the Runbook change capture with the sequence as cells; confirming opens a
  draft PR via the existing flow (forge fake in tests). (AC #2)
