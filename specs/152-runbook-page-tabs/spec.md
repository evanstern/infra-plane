# Spec 152: The runbook page is a brief, one main button, then tabs; reads run on their own

Card: TASK-163. Decision: `docs/decisions/task-158-declutter-plan-runbook.md` (P3, P7, "The page, top
to bottom"; the rule that only a step opens in place). Mock-up: `docs/design/declutter/round-2/index.html`,
the four "Runbook" screens (sources: `docs/design/declutter/round-2/src/option.mjs` `runbook()`,
`docs/design/declutter/round-1/src/options.mjs` `rbHead`, `rbRunBar`, `rbSteps`, `rbStepRow`, and
`docs/design/declutter/round-1/src/content.mjs` `RB`, `rbStatus`, `rbStart`, `rbOutput`, `rbDoneBand`).

## What is built

`apps/web/app/components/runbooks/runbook-page.tsx` and its route `agents.runbooks.$id.tsx`, top to bottom:

1. **Crumbs**: Automation › Runbooks › title (Automation links `/agents`, Runbooks links
   `/agents#runbooks`).
2. **Brief**: the title with a run-state mark; one muted line: "For <entity> · N steps: R read, C run a
   command" (counts from the runbook's cells; the entity only when a run or the runbook names one). The
   source path, locator and version leave the head and go to the About tab. A runbook with steps that
   cannot run says so in the line ("1 step cannot run"). `paramsError` and `truncated` notices stay.
3. **One main button and the run band**, by state:
   - *No open run*: the runbook's intro sentence (the first prose paragraph, if any), then a start
     block: "This run reads N times on its own and stops at C commands for your approval." and one
     primary button **Start the run** (opens the existing `RunDialog` when the runbook has params,
     else starts directly). The "approve once" choice in the mock-up is TASK-165 and is **not** built
     here. When the runbook has no runnable steps there is no button.
   - *Open run*: a waiting band: "Step K of N is waiting for you" and, muted, "Started <time> · steps
     that only read ran on their own". The step that waits is open in the Steps tab and holds the
     button for it (the existing preview / confirm / skip flow of that step, unchanged; TASK-164 later
     moves the command's plan into the step). There is no "Run step K" and no "Run to next write"
     button anywhere.
   - *Finished run*: a done band: "Run finished. K of N steps done." plus the run's started time and
     duration; any skipped step named.
   - `documentChanged` notice stays, in the band.
4. **Reads run on their own.** After a run starts, and after any step completes successfully, the page
   calls the existing step API with `{ toNextWrite: true }` (`stepRunbookRun`), so consecutive read
   steps run without a click and the run stops at the next command (or finishes). Do not loop on a
   failure: a failed read stops and shows its step. The server behaviour (`packages/core/src/app/runbooks/service.ts`
   `toNextWrite`) is reused, not changed. If starting a run can do this server-side in one call with
   an existing option, use that instead; do not add a new API for it.
5. **The open-run guard (P7).** Pressing Start while this runbook has an open run (any run in
   `runs` with `state === "open"`) does not start a second run: a dialog says "A run of this runbook
   is open: step K of N waits for you. Continue it?" with **Continue the open run** (navigates to that
   run, `runbookPath(id, runId)`) as primary, and **Start a new run** as secondary (starts as today).
   Visiting the runbook without a run selected while one is open shows that open run's band with a
   "Continue" link, rather than the start block.
6. **Tabs** (`SectionTabs`, see below): **Steps** (count of steps; selected), **About this runbook**
   (the intro prose, source path, locator, version, host commands it uses), **Earlier runs** (count;
   one line each: date, "finished, K of N steps" / "open, step K waits" / skipped step named,
   linking to the run).
7. **Steps one line each.** A step row: number, state mark, the step's text in words, and on the right
   either its result/time (done) or "reads" / "needs your approval" (to do). Only steps open in place
   (`details`/button with `aria-expanded`). Open body: the note, the command text when there is one,
   and for a done step its output in a nested "Output" disclosure ("exit code 0 · 0.8 s"), output
   pre-formatted. The step that waits is open by default; the step that just ran keeps its output open.
   The prose segments of the document are not interleaved with the steps any more: the document's
   prose is the About tab (keep the steps' own descriptions from their cells).
8. JSON anywhere on this page (step parameters, previews) uses `formatJson` /`JsonBlock` if they exist
   on the base branch; otherwise `JSON.stringify(value, null, 2)` in a `pre`.

**SectionTabs.** If `packages/ui/src/components/ds/section-tabs.tsx` does not exist on the branch, add
it with exactly this API (TASK-181 and TASK-160 build the same file; the first to merge wins and the
others reconcile): `SectionTabs({ tabs: { id; label; count? }[], value, onValueChange, label, panels:
Record<string, ReactNode> })`; WAI-ARIA tablist (`role="tablist"`, tabs with `aria-selected` and
`aria-controls`, panels with `aria-labelledby`), Left/Right/Home/End, only the selected tab in the tab
order; the count is a small mono number. Signal tokens only.

## Acceptance

- SC1. The runbook page matches the round 2 mock-up's four runbook screens (before a run, stopped at a
  command, output shown, finished): brief, one main button or band, tabs, one-line steps. (AC1)
- SC2. Starting a run while one is open asks to continue the open run first. (AC2)
- SC3. Reads run on their own up to the next command; no "Run to next write" or "Run step K" button.
- SC4. Web tests (`apps/web/test/` runbook tests) and `e2e/runbooks.spec.ts` (and other e2e that drive
  a runbook) updated; no test skipped. `docs/help` notes and `docs/runbooks.md` that describe the page's
  buttons updated.
- SC5. `pnpm check` green; screenshots at 1440 and 390, light and dark, for the four states, in
  `/mnt/project-files/declutter-build/task-163/`.
