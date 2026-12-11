# Implementation Plan: Plans and record writes in chat

**Spec**: [spec.md](spec.md) · **Task**: TASK-93 · **ADRs**: 0009, 0022, 0023, 0024

## Summary

Add `plan_change` to the chat set behind a hard `apply_change` refusal; render chat-proposed
plans as a guarded plan block built from the created plan; add the raw change section to
`PlanCard`; record where an approval happened; add the `record` effect machinery (pending
confirmation, confirm, cancel, undo) proven with a test-only operation.

## Technical context

`packages/core` (`app/qa-tools.ts`, `app/qa.ts`, `app/displays.ts`, `app/operations/*`,
`app/gate.ts`, `domain/plan.ts`), `packages/contracts` (`display.ts`, `qa.ts`, plan schemas),
`apps/api` (plan routes, qa routes, `qa-stream.ts`), `packages/ui` (`plan-card.tsx`,
`approve-guard.tsx`, `display-blocks.tsx`, `diff-view.tsx`), `apps/web` (Ask, plan page),
`scripts/check-tokens.mjs` (`reservedHues.warn.files`).

## Design

- **Chat set.** `CHAT_BASE_TOOL_SET` + `plan_change`. `qa-tools.ts` refuses any operation whose
  id is `apply_change`, or whose effect is `change` and is not `plan_change`, before
  `invokeOperation` (audited as refused with reason "not callable from chat").
- **Plan display.** `plan_change.display` → `plan` kind: projector reads the created plan by id
  through the gate/store (not the model's input) and builds the plan payload (id, version,
  action, target, steps, destructive, loss summary, raw change, expiresAt, status). Created
  plans are shown automatically (no `show` needed); the first plan of a turn → full block,
  further ones → `planRow` payload variant; destructive → compact variant.
- **Raw change.** `PlanRawChange` view (raw action, params JSON, the command line or diff the
  adapter will run where known) on the plan view; `PlanCard` renders it in view on the plan page
  and collapsed (first lines) in the block; opening it fires `onRawOpened`.
- **Approval via.** Approval record `via?: "chat" | "plan-page"`; approve endpoint accepts it;
  audit entry carries it; plan page shows "approved in chat" in the settled line.
- **Record machinery.** `Operation.preview?(ctx, input) → { records: { kind, id, label,
  state? }[], summary, reasonRequired }` and `Operation.inverse?` (an operation id plus input
  builder). Tool phase: a `record` op call → `preview` runs (read-only), a `PendingConfirmation`
  (id, operation, input, preview, expiresAt = now + 15 min) is stored on the answer record, the
  step settles as "awaiting confirmation", the tool phase stops; a `confirmation` QaEvent and
  data part. Service: `confirm(answerId, confirmationId, reason?, actor)` runs the op via
  `invokeOperation` (surface ui, via assistant, reason in the audit entry's reason field) and
  settles it; `cancel` settles with nothing written; `undo` runs the inverse when declared.
  Only the operator who asked may confirm.
- **API.** `POST /api/qa/answers/:id/confirmations/:cid/{confirm,cancel,undo}` with the existing
  session and CSRF handling.
- **UI.** `PlanBlock` (PlanCard in one column + ApproveGuard enabled on raw open), `PlanRow`,
  `PlanBlockCompact`, `Confirmation` (inline, no border, no fill, bold question with "asks first"
  mark, record rows with pills and ids, own-record line, reason field, Confirm/Cancel; settled
  line with actor tag, "via assistant", Undo).
- **Prompt rule.** Answer prompt: never call a plan safe to approve; say approval is the
  operator's.

## Phases

1. Core and contracts: chat set and refusal, plan projector and payload variants, approval via,
   record machinery with a test-only operation; tests (AC #1-#3).
2. API, UI, web, screenshots.

## Gates

`pnpm check` (token checks incl. amber rules); MCP golden unchanged; existing plan and gate tests
unchanged; e2e in CI; screens compared with `docs/design/product/confirmed/`.
