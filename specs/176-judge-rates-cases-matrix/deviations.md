# Deviations from the spec (TASK-198)

1. **Calibration cases are injected, not imported.** Core does no file I/O, so
   `JUDGE_CALIBRATION_CASES` is gone from core. `parseJudgeCalibration` validates the file
   (zod, at least 40 per label) and the server's `loadJudgeCalibration` passes the cases in as
   `judgeCases`. With none, the judge check answers `models.unavailable`. The Dockerfile copies
   `evals/judge`.
2. **The demo judge is a word-overlap fake.** On the 45 + 45 set it reaches about 91% TNR and
   about 51% TPR, so the demo shows the TPR warning. `llm-fake` is unchanged; the API and e2e
   tests expect `below == ["tpr"]` for the demo.
3. **Legacy results.** A stored result with only `agreement` is marked `legacy` and `stale`;
   it is below the bar when agreement is under the lower of the two bars.
4. **Old bar variable.** `IP_JUDGE_MIN_AGREEMENT` (and the file's `judgeMinAgreement`) stay as
   the fallback for both bars; a startup note says it is superseded.
5. **Rejected-plan drafts** carry an empty `expect`, so they do not validate until the operator
   fills it in (SC2 is met after that). They use a single `prompt` (or `turns`) and no
   `waitFor: "plan"`, because the forbidden minefield makes proposing the plan a failure.
6. **Extra create variants.** `from: "answer"` and `from: "tool"` were added beside the spec's
   conversation, plan and audit sources. A refused call is found through the audit row
   (`turnId`, `outcome: "refused"`, `tool`).
7. **Set files.** `Config.evalSetFiles` (name to path) comes from `IP_EVAL_SETS`; writability is
   checked with `accessSync`; the demo set is never writable. `EvalService.replaceSet` makes an
   added case part of the next run. Draft audit entries carry ids and versions, never case text.
8. **Matrix.**
   - The provider config has no model list, so candidates are the models roles are set to, plus
     a typed model on a configured provider.
   - An `eval-matrix` record type was added; the override is scoped with `AsyncLocalStorage`.
   - A running matrix locks the eval service, so manual runs are refused meanwhile.
   - A judge-role run also stores `judgeCheck` (TPR/TNR) on its run record.
   - A matrix with no live driver (after a restart) is closed as failed at startup.
9. **New error codes:** `evals.draft_not_found`, `evals.draft_conflict`, `evals.draft_invalid`,
   `evals.source_invalid`, `evals.set_not_writable`, `evals.matrix_invalid`.
10. **E2E walks** for models, drafts and Compare models were updated or added but could not be
    run here (no docker).
11. **Help notes** went into `docs/help/settings.md` (Answer quality section) rather than a new
    note, so the help INDEX is unchanged.
