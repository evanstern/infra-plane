# Tasks: Plans and record writes in chat

**Spec**: [spec.md](spec.md) · **Plan**: [plan.md](plan.md)

## Phase 1: Core and contracts (US1, US2, US3, US4)

- [x] T001 Chat set gains `plan_change`; tool phase refuses `apply_change` and any other `change`
      op, audited; tests (AC #1)
- [x] T002 Contracts and core: `plan` display payload (full, row, compact variants); projector
      reads the created plan; first plan full, further plans rows, destructive compact; tests
- [x] T003 Raw change view on plans (raw action, params, command or diff where known); plan view
      and payload carry it; tests
- [x] T004 Approval `via` (chat | plan-page) on the approval record, endpoint input and audit;
      tests (AC #2)
- [x] T005 Record machinery: `preview`, `inverse`, pending confirmation on the answer, the
      `confirmation` event and part, confirm/cancel/undo services with reason and actor checks;
      test-only `record` operation; tests (AC #3)
- [x] T006b Apply's result returns to the model: plans of the conversation are re-read as live
      `get_plan` chunks on a later turn (max 4, newest first); tests
- [x] T006 Prompt rule: never call a plan safe to approve; tests that the assistant cannot
      approve, apply or record a restore proof

## Phase 2: Surfaces

- [x] T007 API: confirm/cancel/undo endpoints; approve accepts `via`; `confirmation` and plan
      display parts mapped; tests
- [x] T008 UI: raw change section on PlanCard; PlanBlock with the guard, PlanRow, compact
      destructive; Confirmation and settled line; gallery entries; token checks
- [x] T009 Web: Ask renders plan blocks, rows and confirmations live and on reload; approve and
      reject from the block; confirm/cancel/undo; plan page shows the raw change and "approved in
      chat"; tests
- [x] T010 Screens: plan block guard closed and opened, destructive compact, plan rows,
      Confirmation and settled line; 1280 px and 390 px, light and dark
- [x] T011 Biome, `pnpm check`, deny-list
