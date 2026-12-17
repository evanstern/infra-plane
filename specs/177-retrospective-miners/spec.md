# Feature Specification: Retrospective miners — interface, knowledge gaps and eval cases

**Spec:** 177 · **Card:** TASK-199 · **Created:** 2026-12-17 · **Status:** Ready

**Input:** ADR-0127 (evaluation and knowledge layers; the guard only raises the bar), ADR-0051
(knowledge capture: operator-only, one confirmation with Undo; research items in the Inbox),
ADR-0111 (audit spans), spec 176 (`eval-case-draft` record and "Make eval case"), spec 173 (guard:
turn taint, `screenProposal`). Later miners: TASK-210 lessons, 211 runbook drafts, 212 memory,
213 policy hints. They must fit the interface below without changes to it.

## Outcome

A weekly core job reads a window of audit rows through the record store, finds patterns in code,
and proposes knowledge back as Inbox items. The draft model role only words a proposal; it never
decides what is proposed. Every proposal cites its audit rows by sequence number and hash. Two
miners ship: knowledge gaps and eval cases.

## Decisions

- **D1. Interface.** `RetrospectiveMiner` in `packages/core/src/app/retrospective/types.ts`:
  `id`, `describe`, `mine(window: AuditWindow, ctx) → Finding[]`. A `Finding` is
  `{ kind, key (stable de-dup key), evidence: {seq, hash}[] (≥ 1), facts (structured, code-built),
  tainted: boolean, proposal: ProposalDraft }`. Miners are pure over the rows they are given plus
  read-only lookups (`ctx.records.get`); they never write. A runner owns windowing, de-dup, wording,
  screening and filing.
- **D2. Config.** `IP_RETRO_MINERS` lists enabled miners (default: none, so nothing runs by
  assumption); `IP_RETRO_SCHEDULE` (cron, default Monday 06:00 local), `IP_RETRO_WINDOW_DAYS`
  (default 7), `IP_RETRO_MAX_PROPOSALS` (default 20 per run). zod-checked with doc-page errors.
  A "Run now" button in Settings for the operator.
- **D3. The window and citations.** The runner reads rows with seq in `(lastSeq, now]` capped by
  window days, verifying each row's hash against the chain as it reads (a broken chain stops the
  run with an Inbox item saying so; nothing is proposed). Evidence cites `{seq, hash}`; the proposal
  view links each to the Audit page row.
- **D4. Wording.** The runner asks the `draft` model role to write a one-line title and a short
  body from the finding's `facts` only (never the raw rows' free text), with a fixed template
  fallback when no model is configured or it fails. The wording passes the guard at stage `memory`
  when the guard is on (spec 173 `screenProposal`); flag or block marks the proposal tainted.
- **D5. Taint.** A finding is tainted when any evidence row was in a tainted turn, or wording was
  flagged. Tainted proposals show "Needs your review" and their accept action opens the full
  preview (no one-click accept); untainted ones still need one confirmation (ADR-0051 D1). Nothing
  is ever accepted automatically.
- **D6. Filing.** Each run files one Inbox item of kind `retrospective.weekly` listing its
  proposals (each with Accept, Dismiss, Open evidence). De-dup by `key`: a key dismissed or
  accepted in an earlier run is not proposed again for 90 days unless new evidence doubles.
- **D7. Knowledge-gap miner.** Groups abstained answers and answers with unsupported citations in
  the window by topic: topic = the normalized top terms of the question plus the sources searched
  (code-built, no model). A group with ≥ 3 questions (configurable) becomes a finding proposing
  "Add knowledge about <topic>"; accepting opens a research item (ADR-0051 D4) holding the questions
  and sources, so the operator writes the knowledge, not the miner.
- **D8. Eval-case miner.** Failed answers (operator thumbs-down if recorded, abstained when sources
  existed, unsupported citations) and rejected tool turns (plans rejected, calls refused by policy or
  guard) become findings proposing an eval case; accepting creates an `eval-case-draft` (spec 176
  D3) prefilled the same way "Make eval case" does, so the operator reviews it before it joins a set.
- **D9. Audit and spans.** Each run writes `retrospective.run` with counts; each accept or dismiss
  is audited with the finding key and evidence seqs.
- **D10. Docs.** Help note "Weekly retrospective" (what it reads, what it proposes, why it never
  accepts on its own); a docs page per miner with its config; the memory/knowledge layer pages.

## Success criteria

- **SC1.** Interface and runner exist; miners are toggled by config; with none enabled nothing runs. (AC #1)
- **SC2.** Over a seeded audit window (store-memory) the two miners propose Inbox items whose
  evidence cites the right seqs and hashes; a tampered row stops the run. (AC #2)
- **SC3.** Accepting an eval-case proposal creates an `eval-case-draft` that validates. (AC #3)
- **SC4.** A finding with a row from a tainted turn shows "Needs your review" and cannot be accepted
  without opening it. (AC #4)
