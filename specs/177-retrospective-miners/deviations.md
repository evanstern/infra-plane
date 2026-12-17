# Deviations from the spec (TASK-199)

1. **Cron is limited.** `IP_RETRO_SCHEDULE` accepts `M H * * D` only (one minute, one hour, a
   weekday 0-7 or `*`), because the scheduler's cadences are daily and weekly times of day. Other
   cron lines are a start-up problem naming the variable and `docs/retrospective.md`.
2. **Own tick as well as a job kind.** The scheduler creates schedules only for an operator or an
   agent key, so a default weekly schedule cannot be seeded at start-up. A small tick
   (`createRetroTick`) driven by the same 30 second ticker runs the slot; the job kind
   `retrospective.weekly` is also registered so an operator can schedule it. A missed slot is not
   caught up.
3. **Two Inbox kinds.** A kind's group is fixed, so `retrospective.weekly` is "When you can" and a
   chain-broken run files `retrospective.stopped` under "Cannot wait".
4. **Answers are found through audit rows.** A turn enters the window through an audit row that
   carries its `turnId` (written by the assistant's tool calls). An abstained turn that made no tool
   call has no row to cite and is not mined. `MinerContext.records` offers only `get`.
5. **Operator thumbs-down is not mined.** Nothing records it yet.
6. **Taint comes from `ctx.turnTainted`; the guard is wired.** `turnTainted` and `screenProposal`
   stay optional on the runner and wording, and the server (`retrospective-wiring.ts`) passes both
   when a guard chain is enabled (spec 173). `screenProposal` is the memory stage's function that
   knowledge capture also uses, called with origin `retrospective:<finding kind>`; a flag or block
   taints the proposal. `turnTainted(turnId)` reads the turn's audit rows and is true when any
   carries `guard.taint = "tainted"`. With no guard configured neither is passed and behaviour is
   as before. Covered by `apps/server/test/retrospective-guard.test.ts`.
7. **Research item shape.** `ResearchItemRecord` gains an optional `questions` list (and
   `inbox.openResearch` an optional `questions` input); `question` is the first, so older readers
   still work.
8. **Audit rows.** The audit arguments name the finding as `findingKey` because the redactor
   removes any argument called `key`. The API routes write the one row per call; the service writes
   rows itself only for scheduled runs (and for everything when no route does).
9. **Audit page link.** Evidence links are `/audit?seq=<n>`; the Audit page does not yet scroll to
   that row.
10. **Web pages (built in T008).** The review page is `/retrospective/:id` (route
    `retrospective.$id.tsx`): it reads `GET /api/retrospective/runs/:run`, lists each proposal with
    its miner kind, wording and links to `/audit?seq=<n>`, and calls the accept and dismiss routes.
    A tainted proposal shows "Needs your review", hides Accept and its wording until "Open preview"
    is chosen, and then sends `opened: true`. "Run now" is a new Settings section, "Weekly
    retrospective" in the Assistant tab (which makes 21 sections). Wire schemas are in
    `packages/contracts/src/retrospective.ts`. Unit tests only; no e2e walk changed.
11. **New record type and error codes.** `retro-run` (conditional write), and `retro.conflict`,
    `retro.not_open`, `retro.needs_review`.
