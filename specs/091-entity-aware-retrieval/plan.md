# Plan: Entity-aware retrieval

**Task:** TASK-114 · **Spec:** [spec.md](spec.md)

## Files

- `packages/core/src/app/qa-query.ts`: `matchEntityNames(question, names)` (exported, pure);
  `QueryOptions.entityNames?: readonly string[]` (already resolved); search per source with the
  question plus each matched name; fusion over all rankings.
- `packages/core/src/app/qa.ts`: `QaOptions.entityNames`; resolve with the deadline and a 60 s cache
  (injected clock); pass the list to `runQuery`.
- `packages/core/src/app/qa-prompts.ts`: the new rule in `SYSTEM_PROMPT` (renumber nothing that other
  prompts reference by number; append as the next number). Update prompt goldens/snapshots if any.
- `apps/server`: build `entityNames` from the inventory service (VMs, nodes), the catalog service
  (service names) and stacks when present; wire into the Qa options in `app.ts`.
- `packages/contracts/src/evals.ts`: `mustNotContain`; core eval runner checks it; web case table
  shows the failing phrase (reuse how `mustContain` misses are shown).
- `evals/golden/demo.json`: the new case. Check `pnpm eval:demo` still meets its thresholds.
- `docs/`: where the Q&A retrieval or evals are documented (grep for `mustContain`), add
  `mustNotContain` and one paragraph on entity-aware search.

## Tests (first)

- `packages/core/test/qa-query*.test.ts`: `matchEntityNames` (case, whole word, longest first, cap 3,
  min length, regex characters, duplicates); the live case with a word-match source (entity notes
  reach the chunks; without names they do not); entity search failure and timeout accounting; a hit
  found twice is fetched once.
- `packages/core/test/qa*.test.ts`: `entityNames` throwing or slow means no names; cache honoured.
- contracts + eval runner: `mustNotContain` pass/fail.
- server: the wiring passes inventory names (a small test against the fake hypervisor).
