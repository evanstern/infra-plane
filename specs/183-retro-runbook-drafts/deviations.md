# Deviations from the spec (TASK-211)

1. **The `runbook-draft` action also carries `citations`** (audit seqs). The pull request
   description must cite the audit rows (D5), so the action holds them next to `path`, `title`
   and `markdown`.
2. **Prefilled repository is the first configured one.** The accept opens the review by the same
   stub-conversation route as lessons (spec 182 deviation 6), which submits a finished draft; the
   review is a confirmation, not an editor with a picker. The draft names `repos[0]` and base
   `main`; with several configured repositories the operator who wants another cancels the
   confirmation and uses the Capture menu. The current file at the path is read from `main` so
   the diff is honest.
3. **Shared stub helper.** The lessons stub conversation code moved to `capture-stub.ts`
   (`openStubReview`) and is reused by `runbook-capture.ts`; lesson behaviour is unchanged.
4. **`MinerContext` gains optional fields** (`runbookGapMin`, `runbookMinLen`, `runbookMinCount`,
   `cellTool`, `runbookCellTools`). `cellTool` is the registry rule for what a cell may name (the
   default tool set minus `apply_change`); `runbookCellTools` lists the cell tools of existing
   runbooks (list + get on the runbook service). Absent, any plain operation id counts and no
   runbook covers anything. The miner interface is unchanged.
5. **Capture-off is decided by the runner** with `RetroRunnerDeps.runbookCaptureOn`, counted as
   `runbook-drafts: capture-off` in `skipped`; a later accept with capture gone refuses with
   `retro.capture_off`.
6. **A sequence must contain at least one change.** Reads are kept only between changes, but a
   sub-sequence of reads alone would otherwise qualify; it is not proposed.
7. **Covered means in order, not adjacent.** A sequence is covered when its operations appear in
   order among an existing runbook's valid cells, with other cells allowed between.
8. **Secret handling.** An argument is treated as secret by name (pass, secret, token, key, auth,
   cookie, credential, private, bearer, cert) or by value (credential-shaped text, long
   high-entropy words, URLs with embedded credentials). Its parameter is declared in the draft
   with no example. Nested (object or array) arguments are left out with a comment in the cell.
9. **Web.** The review link on an accepted proposal covers both kinds (`captureReviewPath`,
   label "Review the runbook change"); the page names the kind "Runbook draft".
