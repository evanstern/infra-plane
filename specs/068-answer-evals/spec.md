# Feature Specification: Answer-quality evals

**Feature branch:** `claude/project-thread-k8jklu` · **Card:** TASK-52 · **Spec:** 068
**Status:** Draft. The metric set and where real-gateway runs live (W3-OC-1) are on decision
cards to the operator; this draft follows the recommended answers (full metric set; runs inside
the deployment) and is revised if the operator picks otherwise.

## Context

Answers carry citations checked at three levels (ADR-0010); the level-3 judge rules each
citation supported, unsupported or not verified, with a stored reason (TASK-16). On the
2026-12-10 real-gateway run 5 of 55 citations were not verified, all for reason `parse`
(docs/design/qa-debt-sweep-2026-12-10-runbook.md, OC-1). Nothing measures answer quality across
questions or over time. The repository is public: no site question, answer or source text may
be committed.

## Design decisions for this spec

- **D1. Golden sets.** A golden set is a versioned JSON file validated by a zod schema: a list
  of cases, each with an id, a question, `expect` (`answer` or `abstain`), the source ids an
  answer must cite (`mustCite`), optional phrases the answer must contain, and tags. The repo
  holds one set, `evals/golden/demo.json`, written against the fake and demo sources only. A
  deployment points `IP_EVAL_SETS` at its own set files (outside the repo), listed by name.
- **D2. Metrics (operator's pick, recommended).** Per case and per run:
  - citation precision: supported citations over judged citations;
  - citation recall: `mustCite` sources cited over `mustCite` sources;
  - abstention accuracy: abstained when `expect` is abstain, answered when it is answer;
  - judge-verified rate: citations with a level-3 verdict over all citations, with the
    not-verified reasons counted (so `parse` is visible);
  - latency: time to the standing answer, and judge time.
  A run's totals are micro-averages over cases; each case keeps its own numbers.
- **D3. Runner.** A core eval runner asks each case through the same Qa service the chat uses
  (no special path), waits for the judge, reads the answer record, and scores it. Runs are
  bounded (concurrency 2, a per-case deadline) and cancellable. Eval questions are tagged so
  they never appear in the operator's Ask history.
- **D4. CI.** `pnpm eval:demo` runs the demo set with the fake LLM and fake sources and fails
  below thresholds stored beside the set (`evals/golden/demo.thresholds.json`). It runs in the
  `check` job. With fakes the numbers are deterministic; the job proves the runner and catches
  regressions in retrieval, citation and abstention logic.
- **D5. Real-gateway runs (operator's pick, recommended).** Inside the deployment: the operator
  starts a run of a named set from Settings > Answer quality. Results are stored as `eval-run`
  records (case scores and totals, no answer text beyond the answer record ids), and the page
  shows a trend of each metric across runs. Starting a run is an operator-only record write;
  no schedule runs evals in this card.
- **D6. Judge prompt tuning.** The judge prompt asks for exactly one of three words and gives
  two examples; the parser accepts the word with surrounding punctuation, case, quotes, a JSON
  object `{"verdict": ...}`, or a leading "Verdict:" label, and still records `parse` for
  anything else. Replay tests use recorded-style reply shapes (no site text). The demo set's
  thresholds include zero `parse` reasons.

## User stories

### US1: CI catches a quality regression (P1)
A change that drops a required citation or stops abstaining on a no-source question fails
`pnpm eval:demo` in CI with the case named.

### US2: Track quality over time (P1)
The operator runs their site set from Settings > Answer quality; the run's metrics and the
trend across runs show, and each case links its answer.

### US3: Fewer parse failures (P2)
Judge replies in common non-canonical shapes parse; only genuinely unreadable replies record
`parse`.

## Requirements

- R1 No site data in the repository: the demo set uses fake sources only.
- R2 Eval questions never show in Ask history or the assistant panel.
- R3 Contracts are zod schemas; shared error codes; MCP golden files unchanged.
- R4 ADR-0010 is unchanged; plan.md states this.

## Success criteria

- SC1 `pnpm eval:demo` passes on main and fails when a test removes a required citation.
- SC2 Core tests cover each metric on hand-built answer records.
- SC3 The e2e starts a run of the demo set from Settings and sees its metrics.

## Out of scope

Scheduled eval runs, LLM-graded answer correctness beyond the citation judge, comparing models.
