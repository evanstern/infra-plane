# Spec 154: One approval for a runbook run's commands

Card: TASK-165. ADR: `docs/adr/0131-one-approval-for-a-runbook-runs-commands.md` (Accepted 2026-12-16 at
the sweep sign-off; it is the rule, read it first). Builds on ADR-0132 / spec 153 (TASK-164: a step's plan in
place) and spec 152 (TASK-163). Decision: `docs/decisions/task-158-declutter-plan-runbook.md` (Q4). Mock-up:
`docs/design/declutter/round-2/index.html`, "Runbook: before a run" (`rbStart` in
`docs/design/declutter/round-1/src/content.mjs`).

## What is built

1. **The choice at the start** (ADR-0131 decision 1). When a runbook has two or more `infra-plane-sh` command
   cells, the start block shows a radio group (legend, visually hidden: "How to approve the commands"):
   "Ask me at each command" (default) and "Show me the N commands now and approve once" (the mock-up's
   wording, "both" when N is 2). With one command or none, no choice is shown.
2. **Show them first.** Choosing the second and pressing Start the run starts the run as today, then shows,
   before any command runs, every command cell resolved for this run: exact text with parameters substituted,
   host, account, timeout (from each command step's preview, which changes nothing), and one button
   **Approve these N commands** plus **Ask me at each instead**. Reads still run on their own.
3. **The run approval** (decisions 2, 7). An operator-only API route (no tool-registry operation: the registry must hold no
   approving operation, `packages/core/test/qa-plan-chat.test.ts`, so agents can never reach it)
   `POST /api/runbooks/runs/:runId/approval`, body `{ fingerprints: [{ step, commandSha256, host, account }] }`
   echoing what was shown) records on the runbook-run record: `approval: { id, by, at, expiresAt, covers:
   [{ step, fingerprint }], state: "live" | "lapsed" | "ended" , endedReason? }`. The service recomputes each
   covered cell's fingerprint and refuses (precheck-failed) if any differs from what the client echoed.
   Operator only; an agent is refused (ADR-0075 decision 3). It writes one audit entry,
   `runbook.run.approved`, listing the fingerprints. zod schemas in `packages/contracts/src/runbooks.ts`; the
   run view exposes `approval` (or null).
4. **Covered steps** (decisions 3, 4, 5). When the operator's own step request reaches a covered command step
   (`stepRunbookRun` with `toNextWrite` continuing, or the step press), the service confirms it (proposes the
   `host.command` plan as today), compares the plan's fingerprint (`packages/core/src/app/gate-host-command.ts`)
   with the covered one, and if equal and the approval is live, approves the plan through the gate with
   `via: "runbook-run"` and `runApprovalId`, then applies it: two gate calls, two audit entries, as ADR-0130.
   The approver's right is checked again by the gate (ADR-0100); a refusal makes that step an ordinary ask.
   Add `"runbook-run"` to `APPROVAL_VIA` in `packages/contracts/src/plans.ts` and carry `runApprovalId` on the
   approval record (optional field). A destructive plan, or any tool cell, is never covered.
   With a run approval live, consecutive covered commands and reads run on in one request (the operator's
   press), stopping at an uncovered write.
5. **A failure stops it** (decision 6). A covered command that exits non-zero, times out or is refused sets
   the approval `ended` with the reason; the run stops at that step and the page says
   "Step K failed, so the approval for the rest of the commands has ended. The next commands ask you again."
6. **Lapse** (decision 7). The approval lapses when the run finishes and after the plan expiry window from its
   time (use the gate's existing plan expiry setting); a lapsed approval covers nothing.
7. **Page.** The run band says "You approved the N commands at HH:MM. They run when their step is reached."
   while live. Each covered step's fine print says "Approved with the run (<time>)" and links its plan.
   Plans list, plan page and audit show `via` "runbook run" in words.
8. **Docs.** ADR-0131 added (Accepted) and indexed in `docs/adr/README.md`; ADR-0075's index line notes
   "Amended by 0131, 0132"; `docs/runbooks.md` gains "Approve a run's commands once"; `docs/help` runbook note.

## Acceptance

- SC1. ADR-0131 is in docs/adr, Accepted, indexed (AC1).
- SC2. A runbook with two commands offers the two choices at start; one or zero commands offers none (AC2).
- SC3. Approve once: both commands run to the end without another approval, each with its own plan, an approval
  entry with via runbook-run, an apply entry, and one `runbook.run.approved` entry (core test).
- SC4. A changed fingerprint (host account or text changed after approval) is not covered: that step asks (core
  test). A destructive plan and a tool cell are never covered (core test).
- SC5. A failing covered command ends the approval; the next command asks (core test).
- SC6. An agent cannot approve a run (core/API test). Lapse after the expiry window (core test, clock fake).
- SC7. Web tests for the choice, the shown commands, the band; e2e `runbooks.spec.ts` gains a walk with the
  approve-once choice (a fixture runbook with two command cells in the demo fakes if the demo has only one);
  screenshots at 1440 and 390, light and dark (start choice, commands shown, approved band, finished) in
  `/mnt/project-files/declutter-build/task-165/`. Gate green.
