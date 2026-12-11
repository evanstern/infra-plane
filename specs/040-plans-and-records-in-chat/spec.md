# Feature Specification: Plans and record writes in chat

**Feature Branch**: `claude/project-thread-k8jklu` (TASK-93, wave 1 product build sweep, lane B)

**Created**: 2026-12-11

**Status**: Draft

**Input**: Backlog TASK-93. "The assistant can propose an external change as a plan and make
own-record writes after one confirm. plan_change callable from chat, rendered as the plan card
with the approve guard; apply stays an operator click and its result returns to the model; the
record effect class with a confirm that lists every record touched." Architecture: ADR-0022
items 5 to 8 (accepted 2026-12-11), ADR-0009, ADR-0023, ADR-0024. Product: SPEC.md sections
8.2, 11.8, 11.11; design system: additions proposal sections 4.11 and 4.12.

## Context

TASK-91 and TASK-92 gave the chat read operations, cited results and display blocks. The chat
cannot propose or write anything. Plans exist (plan, approve, apply through the gate,
ADR-0009); MCP agents already call `plan_change` and `apply_change`. Record writes (snooze,
dismiss, label, acknowledge) do not exist yet as operations: the first ones arrive with the
Inbox (TASK-98, lane A).

Operator decisions that bind this spec:

- Decision 1: a record write is one confirm in chat, listing every record.
- Decision 6: a non-destructive plan can be approved in the plan block once its raw change has
  been opened; a destructive plan only on the plan page.
- ADR-0022 item 7: in chat the model can call `plan_change` and never `apply_change`.
- Q10 (operator, 2026-12-11, decision card "Yes, as the spec proposes"): further plans in a turn
  fold to plan rows, and a destructive plan renders compact, as SPEC §11.11 proposes.

## Design decisions for this spec

1. **Chat set grows by `plan_change` only.** `chat.base` gains `plan_change` (effect `change`).
   `apply_change` is never in any chat set; a test asserts no chat set contains it, and the tool
   phase refuses it by name even if a set were misconfigured.
2. **Plans proposed in chat** are created with `requestedBy` the operator and `via: assistant`
   (audit), and render as a `plan` display block built from the created plan (by reference, as
   TASK-92), not from model text.
3. **The plan block** (§8.2, §11.11): the plan card in one column; the raw change in a collapsed
   section showing its first lines; Approve and Reject in the block; Approve disabled with the
   reason in text until the raw change section has been opened in this block; approving sends
   the plan version the block showed; the settled line names who approved which version, where
   ("in chat") and when. A destructive plan's block has the amber band, "Destructive. Review and
   approve on the plan page" and a link, and no approve control. Apply stays on the plan page.
4. **The raw change section** is added to `PlanCard` (the I7 half of TASK-86): the exact raw
   action, its parameters and the command or diff, collapsed in the block, always in view on the
   plan page.
5. **Approval records where.** The approval record gains `via: "chat" | "plan-page"` (optional;
   absent on old records reads as plan page), shown on the plan page and in the audit entry.
6. **Apply's result returns to the model** on the operator's next turn: the conversation's
   carried context includes the plan's current status as a live chunk (the plan is re-read by
   `get_plan`, not remembered).
7. **Record effect class.** A `record` operation called in the tool phase does not run: the core
   records a pending confirmation (operation, input, the records it will touch, resolved by the
   operation's `preview(input)`), ends the tool phase, and the answer shows a **Confirmation**
   (§11.8). Confirm (with a reason when the operation requires one) runs the operation through
   `invokeOperation` with the reason in the audit entry; Cancel writes nothing. The settled line:
   actor tag, "via assistant", what was written, Undo while the operation declares an inverse.
   A confirmation expires with the conversation turn after 15 minutes.
8. **No real record operation ships here.** The mechanism is proven with a test-only operation;
   TASK-98 (lane A) registers snooze and dismiss as `record` operations with `preview` and
   inverse. Lane A is told when this merges.
9. **Q10 (operator).** First plan in a turn → full plan block; each further plan → a one-line plan row
   (id, title, target, state, "Open") that expands in place; a destructive plan always compact
   (band, title, target, first line of what is lost, link to the plan page).
10. **Confirmation and plan block do not look alike** (Orchestrator call 1): the Confirmation is
    inline, no border, no fill, no band; only a plan uses the plan card.

## User stories

### US1: The assistant proposes a change as a plan (P1)

1. Given a scripted model that calls `plan_change` for a reboot of vm-example-01, the answer
   shows a plan block from the created plan; the plan's "proposed by" is the operator "via
   assistant"; the audit entry carries `via: assistant` and the turn id.
2. A scripted `apply_change` call in chat is refused and audited as refused (AC #1).

### US2: The operator approves a non-destructive plan in chat (P1)

1. Approve is disabled until the raw change section is opened in this block; then approving
   records the plan version shown, `via: chat`, who and when (AC #2), and the block shows the
   settled line. Apply remains on the plan page.
2. A destructive plan's block has no approve control and links to the plan page.

### US3: The assistant writes an own record after one confirm (P1)

1. A `record` operation requested by the model shows a Confirmation listing every record; nothing
   is written before Confirm; Confirm writes and audits with the reason (AC #3); Cancel writes
   nothing; Undo runs the inverse and both writes are audited.

### US4: Several plans in one turn (P2)

1. As design decision 9 (Q10, operator).

## Requirements

- **FR-001** Core: `chat.base` + `plan_change`; hard refusal of `apply_change` in the tool
  phase; `plan` display projector; approval `via`; pending confirmations on the answer record;
  confirm, cancel and undo service functions; `Operation.preview` and `Operation.inverse`
  (optional) for `record` operations; reason requirement flag.
- **FR-002** API: endpoints to confirm, cancel and undo a pending confirmation (operator only,
  CSRF as the existing plan endpoints); approve and reject from the block use the existing plan
  endpoints with `via: chat`.
- **FR-003** Contracts: `plan` display payload; `confirmation` data part and view; approval `via`.
- **FR-004** UI: raw change section on `PlanCard`; `PlanBlock` (guarded approve), plan row,
  destructive compact; `Confirmation` (§4.11); gallery entries; token checks (amber only through
  `PlanCard`; any new file naming an amber token is added to `reservedHues.warn.files`).
- **FR-005** Web: renders plan blocks, plan rows and confirmations in Ask, live and on reload.
- **FR-006** The assistant never says a plan is safe to approve (prompt rule); the assistant
  cannot approve, apply or record a restore proof (tests).
- **FR-007** No site data.

## Success criteria

- **SC-001** Card AC #1 to #3 pass as automated tests.
- **SC-002** Screens: plan block (guard closed and opened), destructive compact, plan rows,
  Confirmation and its settled line, at 1280 px and 390 px, light and dark.
- **SC-003** MCP golden unchanged; existing plan, gate and e2e tests pass.

## Out of scope

Inbox record operations themselves (TASK-98); the panel (TASK-99); starting agent runs.
