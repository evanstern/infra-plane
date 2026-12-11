# Tasks: Assistant architecture ADRs

**Spec**: [spec.md](spec.md) · **Plan**: [plan.md](plan.md)

## Phase 1: Write the ADRs (US1, US2)

- [x] T001 [US1] Write `docs/adr/0022-capability-registry-and-effect-classes.md` (Proposed)
- [x] T002 [US1] Write `docs/adr/0023-core-owned-chat-tool-loop.md` (Proposed)
- [x] T003 [US1] Write `docs/adr/0024-display-blocks-by-reference.md` (Proposed)
- [x] T004 [US1] Write `docs/adr/0025-assist-profiles-per-view.md` (Proposed)
- [x] T005 [US2] Add the four ADRs to the index in `docs/adr/README.md`; point the status line
      of `docs/design/assistant/capabilities.md` at them
- [x] T006 Format with Biome, run `pnpm check` and the deny-list

## Phase 2: Operator verdicts (orchestrator)

- [ ] T007 Put the four ADRs to the operator (OC-3)
- [ ] T008 Set each ADR's status and the index from the verdicts; apply amendments
- [ ] T009 Record the answers (five open decisions, Q1, Q2, Q11) on TASK-89; update dependent
      cards if any ADR is rejected
