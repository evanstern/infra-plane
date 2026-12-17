# Spec 146: Approve and run, and the "Approved. Nothing has run yet." band

Card: TASK-162. ADR: `docs/adr/0130-approve-and-run.md` (Accepted 2026-12-16; read it first, it is the rule).
Decision: `docs/decisions/task-158-declutter-plan-runbook.md` (P6, Q3). Mock-up:
`docs/design/declutter/round-2/index.html` (states review, approved; `K.approvedBand`, `K.planActions`
in `docs/design/declutter/round-1/src/content.mjs`). Builds on spec 143 (plan page tabs).

## What is built

1. **Shared plan actions** in `packages/ui` (e.g. `components/ds/plan-actions.tsx`), used by the plan
   page's PlanCard and by today's chat plan block (`plan-block.tsx`), so TASK-177 reuses it:
   - Pending, not destructive: main button **Approve and run**, then **Approve only**, then **Reject**.
     Approve and run makes the two existing gate calls in order: `POST /api/plans/:id/approve`
     (same planVersion, via, overrideWarnings as Approve) and, if that succeeds,
     `POST /api/plans/:id/apply`. No new gate or API operation. Each is audited as today.
   - Pending, destructive: unchanged (guard, Approve on the plan page only, no Approve and run;
     the chat block keeps no approve control).
   - Approved, no apply started: the **band** "Approved. Nothing has run yet." with one button
     **Run now** and when the approval lapses (the plan's expiresAt, in words: "Lapses at 17:26,
     in 14 min"). If the apply half of Approve and run was refused, the band also shows the
     refusal's message (error code text from the API).
   - Applying / applied / rejected / expired: as today.
2. **Where**: the plan page and the chat plan block. A destructive approved plan shows the band
   only on its plan page with Run now there; elsewhere it links to the plan page.
3. Warnings that need overriding (spec 081) are accepted before Approve and run exactly as before
   Approve (the Checks tab note from spec 143 applies to both buttons).
4. Keyboard: the existing shortcut on Approve moves to the main button.
5. **Docs**: ADR-0130 added (Accepted) and ADR-0080's status line notes decision 5 superseded
   in part (done in the claim commit); SPEC.md §8.2 sentence "Apply stays a second step, on the
   plan page" amended to point to ADR-0130; `docs/help` approve-a-plan and plan-page notes.

## Acceptance

- SC1. ADR-0130 is in docs/adr, Accepted, indexed (AC1).
- SC2. An approved plan that has not run says so, with one button to run it (AC2), on the plan page
  and in the chat block.
- SC3. Approve and run on a non-destructive plan leaves an approval audit entry and an apply audit
  entry (API-level test); a refused apply leaves the plan approved with the band and the reason.
- SC4. A destructive plan never shows Approve and run (test).
- SC5. Web/ui tests, e2e walks that click Approve then Apply updated where the flow changed (keep at
  least one walk using Approve only then Run now, one using Approve and run); screenshots of the
  pending and approved states at 1440 and 390, light and dark; `pnpm check` green.
