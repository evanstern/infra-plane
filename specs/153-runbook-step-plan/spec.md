# Spec 153: A runbook step shows its plan; approve, run and output in place

Card: TASK-164. ADR: `docs/adr/0132-a-runbook-step-shows-its-plan.md` (read it first; it is the rule).
Builds on ADR-0130 / spec 146 (TASK-162: `PlanActions` and the "Approved. Nothing has run yet." band in
`packages/ui/src/components/ds/plan-actions.tsx`), spec 152 (TASK-163: the runbook page) and spec 140
(TASK-159: the plan brief). Decision: `docs/decisions/task-158-declutter-plan-runbook.md` (P8). Mock-up:
`docs/design/declutter/round-2/index.html`, screens "Runbook: stopped at a command" and "output shown,
next command" (sources: `docs/design/declutter/round-1/src/content.mjs` `rbApproval`, `rbOutput`).

## What is built

On the runbook page (`apps/web/app/components/runbooks/runbook-step-row.tsx`, `runbook-page.tsx`):

1. **Preview in place.** When the run's waiting step writes (a command cell, or a tool cell whose effect is
   record or change), the page fetches its preview without a press (the existing step call without
   `confirm`, which changes nothing) and the open step shows it as the mock-up's in-step plan:
   heading "Run this command on <host>?" (a tool cell: the plan brief's title, from TASK-159's brief if the
   preview carries it, else the action in words), the exact command text in a `pre`, then facts:
   "Runs as" (account on host, "stops after N s") and "Changes" (the cell's effect in words; a command
   that is not declared read-only says "Runs a command on the host"). JSON is formatted (`formatJson`/
   `JsonBlock` from TASK-160 if present). The old "Review this step" press is no longer needed for these
   steps.
2. **Buttons in the step**, reusing `PlanActions` where it fits, else the same labels and order:
   - Not destructive: **Approve and run** (main), **Approve only**, **Skip this step**.
     Approve and run = `stepRunbookRun(runId, { step, confirm: true })` (proposes the plan), then
     `getPlan(planId)` and a **match check** against the preview on screen (command: resolved text, host and
     account; tool cell: action, target and params). Match: `decidePlan` approve with the plan's version
     (same body as the plan page's Approve, warnings overridden as there), then `applyPlan`. No match: stop,
     show the proposed plan's own text in the step with its buttons and the note "The plan differs from what
     was shown. Check it before approving." Each call is the existing API; no new endpoint.
   - Approve only = propose + match check + approve; the step then shows ADR-0130's band "Approved. Nothing
     has run yet." with **Run now** (apply) and when it lapses.
   - A refused apply leaves the band with the refusal's message (as spec 146).
   - Destructive (the preview or the plan says destructive): one button **Propose the plan** (confirm), then
     the step says "This plan deletes or replaces something. Approve it on its plan page." with the link. No
     approve control in the step.
3. **While it runs and after.** After apply, the step shows "Running…" and the page's existing polling
   picks up the run; when the step succeeds its output opens in the step (exit code, time), and the page
   continues reads on their own (spec 152) to the next write step, whose preview then shows. A failed command
   shows its output and error in the step and stops.
4. **Fine print.** Under the buttons, a quiet line: "Plan <id>, version <n>, action <action>. Open the plan
   page" (link) once a plan exists. A plan approved or applied on its own page still finishes the step
   (today's `waiting-plan` settle), and the step then shows the band or the output accordingly instead of
   "Open the plan to approve it".
5. **Docs.** ADR-0132 is added (status Proposed in this commit; flipped to Accepted in this PR only after the
   operator accepts it). `docs/adr/README.md` index line. `docs/runbooks.md` ("Host command cells", the
   sentence "you approve and apply it on its plan page") and `docs/help` notes on running a runbook updated.

## Acceptance

- SC1. A two-command runbook (the demo's, or a test fixture with two `infra-plane-sh` cells) can be run start
  to finish without leaving its page: reads run on their own, each command shows its preview, Approve and
  run, output in the step. (AC1; web test + e2e)
- SC2. Each command still creates its own plan, with an approval and an apply audit entry (API-level or
  server test reading the audit log). (AC2)
- SC3. A proposed plan that does not match the preview is not approved by the press (test).
- SC4. A destructive step offers no approve control in the step (test).
- SC5. e2e `runbooks.spec.ts` walks the in-step flow; any e2e that opened the plan page to finish a runbook
  step is updated; no test skipped. Screenshots at 1440 and 390, light and dark: stopped at a command, approved
  not run, output shown with the next command waiting, finished, in
  `/mnt/project-files/declutter-build/task-164/`.
- SC6. turbo check green (store-postgres needs Postgres locally; CI runs it).
