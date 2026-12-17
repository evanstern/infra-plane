# Spec 155: The agent run page is a brief, the proposed plan in place, then tabs

Card: TASK-183. Decision: `docs/decisions/task-158-declutter-automation.md` ("The run page", Q1). Mock-up:
`docs/design/declutter/phase-3/round-1/index.html`, screens "A run that waits for you, proposed" and "A
finished run, proposed" (source: `docs/design/declutter/phase-3/round-1/src/option.mjs` from "The run page,
proposed", lines ~174-250; fixtures in its `F.RUN`). Builds on spec 147 (TASK-177: the shared plan block,
`packages/ui/src/components/ds/plan-block.tsx`), spec 146 / ADR-0130 (Approve and run), spec 151
(SectionTabs), spec 140 (plan brief). ADR-0130 decision 5 already lists the agent run page as a place a
plan that is not destructive can be run.

## What is built

`apps/web/app/routes/agents.runs.$id.tsx` (split into `apps/web/app/components/agents/run-*.tsx` as needed):

1. **Crumbs**: Automation › Run.
2. **Brief**: the title is what was asked (the run's task text; "Agent run" only if it has none), the run's
   state pill, one sentence, and three facts.
   - Waiting on a plan: the sentence says what the agent found and proposes, and that it waits for approval
     (from the run's own fields: its latest message/summary if the runtime gives one, else "It proposes a
     plan and waits for your approval."). Facts: Agent, Started (time · by operator), Found (the run's
     leading hypothesis or latest summary, if any; else Tool calls N).
   - Finished: the sentence is the run's result text, marked as the agent's own words (fact Agent carries
     "· the sentence above is its own words"). Facts: Agent, Took (duration, N tool calls), Changed (each plan
     the run proposed that was applied, as its brief title linking to the plan, "approved by X, done"), or
     Result state for a failed/cancelled run.
   - Other states (working, input-required without a plan, failed, cancelled): a plain sentence of the state.
3. **The plan in place** (Q1): when the run waits on a plan (`waitingOnPlanId`, or a proposed plan pending),
   a section "It proposes this plan" shows the shared plan block (TASK-177) with the buttons of its state:
   Approve and run / Approve only / Reject for a plan that is not destructive; a destructive plan's block
   shows only its "Review and approve on the plan page" link. Under it, a muted line with the run's existing
   actions (reply to the agent, cancel the run) as they exist today. After the plan runs, the page refreshes
   the run as today's polling does.
4. **Tabs** (`SectionTabs`): **What it did** (count of tool calls; selected), **What it thinks** (only for an
   investigation with hypotheses; count), **About this run** (agent with runtime kind, kind, asked by and
   when, about (subject), runbook loaded (link), what its key allows, pull requests if any, run id).
   Today's cards (Asked, Hypotheses, Runbook loaded, Proposed plans, Result, Pull requests, What it did)
   fold into the brief and these tabs; nothing is lost.
5. **Tool calls one line each** (AC3): number, state mark, the result summary in words (`summary`), time; it
   opens in place to: Tool (its id, mono), "Asked with" (arguments) and "Answer" (raw result), both as
   formatted JSON via TASK-160's `formatJson`/`JsonBlock` (two-space indents, braces on their own lines). A
   call without a summary yet reads "Running…". Update `packages/ui/src/components/ds/run-tool-row.tsx` or
   add a run-page row; keep chat's use of `run-tool-row` working.
6. A hypothesis row: leading / ruled out mark, its text, why (muted).
7. `docs/help` note for the run page updated.

## Acceptance

- SC1. The run page shows the brief and the tabs as the mock-up has them, waiting and finished. (AC1)
- SC2. A waiting run shows its plan's block; a non-destructive plan can be approved (and run) there; a
  destructive plan offers no approve control (tests). (AC2)
- SC3. A tool call row leads with its result and opens to its tool id, request and answer, JSON formatted. (AC3)
- SC4. Web tests; e2e walks that open a run page (agents, investigator, paperclip, runtime and any other) updated
  and run locally before the PR; no test skipped. Screenshots at 1440 and 390, light and dark: waiting with a
  plan, finished, a tool call open, in `/mnt/project-files/declutter-build/task-183/`. Gate green.
