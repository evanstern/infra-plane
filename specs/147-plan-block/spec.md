# Spec 147: The plan block — the brief in chat, the buttons of its state, run in place

Card: TASK-177. Decision: `docs/decisions/task-158-declutter-plans-elsewhere.md` (Q1).
Mock-up: `docs/design/declutter/phase-2/round-1/index.html` (the plan block sheet: every state; sources in
`docs/design/declutter/phase-2/round-1/src`). ADR-0130 (Approve and run). Builds on specs 140, 143, 146.

## What is built

1. **The block** (`packages/ui/src/components/ds/plan-block.tsx`, used in chat and wherever a plan is
   embedded) is rebuilt to the mock-up: the brief's title, the state pill, the sentence, the first three
   facts (the rest behind "N more facts" opening in place), the buttons of the state (spec 146's
   `PlanActions`/`ApprovedBand`), and a foot linking to the plan page's tabs
   (`/plans/:id#steps`, `#raw`, `#touches`, `#history`). A plan without a brief falls back to today's
   summary line.
2. **States**: waiting (pending), approved and not run (band + Run now), running (step n of m and the
   current step's label, live via the existing plan polling/log stream), finished (outcome in words,
   e.g. "Done. The backup restores and boots." from the outcome message, plus elapsed time), rejected
   (who and when). Expired and invalid read as "Lapsed" / "No longer valid" with the reason.
3. **Run in place** (Q1): after Approve only, a non-destructive approved plan is run from the block with
   Run now; its progress and result then show in the block (SC2).
4. **Destructive**: the block shows the amber band line and "Review and approve on the plan page" link;
   no approve or run control in any state (ADR-0080 decision 4, ADR-0130 decision 3).
5. The raw change stays one click away (the "Exactly what will run" link in the foot, and the existing
   closed raw-change section is removed from the block in favour of that link; ADR-0080 decision 3
   holds because the raw change is one click away).
6. **SPEC.md §8.2** (`docs/design/product/SPEC.md`) amended to describe this block (the old "Approve is
   disabled until the raw change was opened" text is already superseded by ADR-0080; make the section
   match ADR-0080 and ADR-0130).
7. The block is the shared component TASK-178 (Inbox pane), TASK-183 (run page) and TASK-194 (incident
   page) embed: give it a `variant` or props for those hosts only if needed; keep its API small and
   documented in a comment.

## Acceptance

- SC1. The block shows the brief and the buttons of each state, as the mock-up's sheet has them.
- SC2. A non-destructive approved plan can be run from the block, and its progress and result show there.
- SC3. A destructive plan's block offers no approve or run control.
- SC4. SPEC.md §8.2 is amended.
- SC5. ui/web tests per state; chat e2e walks updated; screenshots of each state at 1440 and 390, light and
  dark (the gallery `/design` route may host a sheet of states if that is how the repo shows components);
  `pnpm check` green.
