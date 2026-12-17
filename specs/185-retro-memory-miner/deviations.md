# Deviations from the spec (TASK-212)

1. **"Rejected or withdrew" is "rejected".** There is no withdraw act on a plan; the only operator
   decline is the `reject` decision (audit tool `reject`, with the plan record), so pattern (b)
   counts those. An approval of the same operation and target in the window (`approve` row) cancels
   the finding.
2. **Routine time needs distinct days.** D2(c) says "at least 3 times"; the miner requires the runs
   in a bucket to fall on at least `IP_RETRO_MEMORY_ROUTINE_MIN` different local dates, so a burst
   of runs in one hour is not a routine. The bucket is the same local weekday, centre hour plus or
   minus one hour (no wrap across midnight); several routines of one operation and target are
   reported separately, greedily by size. Weekday and hour are read in `IP_TIMEZONE` (a new optional
   `timeZone` on `MinerContext` and `RetroRunnerDeps`, UTC by default).
3. **Secret screening is stricter than the redaction rule alone.** A field is skipped when
   `isSecretKey` (now exported from `packages/core/src/domain/redact.ts`, not duplicated) matches
   or when the runbook miner's `looksSecret` name/value check matches; a value that `redactSecrets`
   changes or that equals `[redacted]` is skipped too.
4. **Runs of an operation (the 80 % denominator) are the operator's succeeded rows** of that
   operation; operations are audit tools without a dot, excluding `plan_change`, `approve`,
   `reject` and `apply_change`.
5. **Filing happens in the runner, after wording,** through a `RetroMemoryFiler` (propose, get,
   list retro keys; no accept, by type) wired over the memory service and port in
   `apps/server/src/retrospective-wiring.ts`. The memory service's `MemoryProposeContext` gained an
   optional `hold` (a flag or block verdict from the caller, kept as a `retrospective` verdict) so a
   tainted finding or a blocked wording files a tainted or blocked note. A note that cannot be filed
   is counted as `memory: file-failed` and the run goes on.
6. **Proposal state is read from the note and persisted on sight.** A dropped note is deleted by the
   port, so "dropped within 90 days" cannot be read from memory. The runner and the retrospective
   service sync each memory-note proposal with its note (pending is open, accepted or expired is
   accepted, gone is dismissed; Undo flips it back) and store the change in the run record. A drop
   made on the Memory page is dated when first seen, which only lengthens the 90 day hold slightly.
7. **Accept and Dismiss go through the retrospective routes** (`retrospective.accept` and
   `.dismiss`), which call the note's accept and drop. Their audit row carries the finding key and
   the note id (`resultId`); the `memory.accept` and `memory.drop` rows are written only by the
   Memory page's own routes. The decision answer gained an optional `undo` (the note's token), and
   the page's Undo calls the existing `POST /api/memory/notes/:id/undo`.
8. **A blocked note is a `blocked` flag on the proposal** (record and contract, optional), so the
   page shows only Dismiss. A blocked or needs-review note keeps the memory service's own codes
   (`memory.blocked`, `memory.needs_review`); a tainted proposal without Open on the retrospective
   route is refused `retro.needs_review`. No new error code was added.
9. **The Inbox item reads the note.** `retrospective.weekly` counts a memory-note proposal as open
   only while its note is in the memory service's pending list (when memory is on).
10. **Routine time and the incremental window.** The runner reads rows after the last verified row,
    so with a weekly schedule a later run sees about one week of rows even when
    `IP_RETRO_WINDOW_DAYS` is 28. The 21 day gate is on the configured window as the spec says, but
    the pattern fires in practice on a first run or after a gap. Left as is; changing how the window
    is read is a spec 177 decision.
11. **`WordedFinding` gained an optional `blocked`,** set when the guard blocked the wording, so the
    runner can file the note blocked (D5).
