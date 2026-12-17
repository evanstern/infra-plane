# Deviations from the spec (TASK-210)

1. **Resolutions are found through a richer `alerts.intake` audit row.** Alert resolution wrote no
   audit row that named the group, and `MinerContext.records` offers only `get`. The intake route
   now records `args.groupIds` (the groups the push touched); the miner reads each group and its
   first alert with `get`. A group closed by staleness (no push) has no such row and is not mined.
2. **Threshold counts the pattern's total repeats.** "At least N times on at least one target" is
   read as N repeats across the window, with the targets listed in the facts.
3. **Target and operation naming.** Target kinds are `vm` (audit `vmid`), `stack` (`host` + `stack`)
   and `host`; the operation is the audit tool, or `apply_change:<plan action>` for an applied plan.
   The change must fall between the group's opening and closing, within the fix window, on the
   group's own entity; the latest such change is the fix.
4. **`MinerContext` gains two optional fields** (`lessonFixWindowMin`, `lessonMinRepeats`) and the
   run record gains optional `skipped` (counts by reason, `lessons: capture-off`). The miner
   interface itself is unchanged.
5. **Capture-off is decided by the runner.** `RetroRunnerDeps.lessonCaptureOn` (absent means off)
   drops `lesson-draft` findings before de-dup and the cap, counting them in `skipped`.
6. **Accept opens a stub conversation.** The capture confirmation lives on an answer of a
   conversation the operator owns, so accepting creates a conversation with one stub answer
   ("Lesson proposed by the weekly retrospective") and calls `QaCapture.submit` on it; the proposal's
   `resultId` is that conversation and the review page links to `/ask/<id>`. If the review cannot
   be opened the stubs stay (harmless) and the proposal stays open (`retro.capture_failed`). New error
   codes `retro.capture_off` and `retro.capture_failed`.
7. **Lesson sources are audit rows.** The prefilled lesson cites `audit:<seq>` refs titled
   "Audit row <seq>".
