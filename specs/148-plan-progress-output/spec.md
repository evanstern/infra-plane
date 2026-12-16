# Spec 148: Real progress and each step's output on the plan page

Card: TASK-161. Decision: `docs/decisions/task-158-declutter-plan-runbook.md` (P4, P5).
Mock-up: `docs/design/declutter/round-2/index.html` (running state, `K.planProgress`; step output in
`docs/design/declutter/round-1/src/content.mjs`). Builds on specs 143 and 146.

## What is built

1. **No bar without a number** (AC1). The bar fixed at 30% (find it in packages/ui plan-card or
   apps/web plans.$id.tsx) is removed. The progress line reads "Step 3 of 5 · <step label> · 2 min 10 s".
   A bar is drawn only when the running step's source reports a figure (a percentage or done/total in the
   task log or step status, e.g. a Proxmox task's progress, a backup's bytes); otherwise elapsed time only.
   Where the gate or task-log already carries such a figure, surface it through the plan view
   (contract field on the step, optional); do not invent one.
2. **Output with its step** (P5): a step row, when opened, shows its output: the task-log lines of that
   step (the log already tags lines with `[step n]`), last lines first (the last 10) and the rest behind
   "Show all N lines". For a `host.command` plan (ADR-0075), the step shows stdout and stderr from the
   `host-command-run` record (keyed by plan id), each labelled, with the exit code (AC2). A finished
   step row shows a one-line result in words when the step has a message.
3. While running, the running step's row is open and its output streams (existing log stream).
4. Output text is shown as plain preformatted text; JSON output uses `formatJson`.

## Acceptance

- SC1. No progress bar is drawn without a number behind it (test: a running plan without a figure has no
  progressbar role; with a figure it has one with aria-valuenow).
- SC2. A host.command plan shows its stdout, stderr and exit code on the plan page (API serves them on the
  plan detail or a step-output route; test).
- SC3. Step output shows last lines first with the rest on click.
- SC4. Tests; e2e (runbook host-command walk shows output on the plan page); screenshots of a running and a
  finished plan with output at 1440 and 390, light and dark; `pnpm check` green.
