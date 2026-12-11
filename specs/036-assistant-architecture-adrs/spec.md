# Feature Specification: Assistant architecture ADRs

**Feature Branch**: `claude/project-thread-k8jklu` (TASK-89, wave 1 product build sweep, lane B)

**Created**: 2026-12-11

**Status**: Draft

**Input**: Backlog TASK-89, "Decide the assistant capability architecture". Turn the four
architecture decisions of `docs/design/assistant/capabilities.md` into ADRs, carrying the
operator's answers already recorded in `docs/decisions/task-96-product-ia.md` and the rules
tagged TASK-89 in `docs/design/product/SPEC.md` section 11. The operator accepts, amends or
rejects each ADR (runbook OC-3). Nothing in lane B after this task is dispatched until then.

## Context

The capabilities note is a proposal. SPEC.md section 11 builds the assistant panel on it and
tags every rule that waits on it "TASK-89". The operator has answered the note's five open
decisions and two further ones (approval in chat, starting an agent run) in the product design
thread. Those answers are the operator's word but are not yet architecture of record. Three
open questions of SPEC section 17 are settled here: Q1 (the effect class of starting an agent
run), Q2 (whether the four decisions are accepted) and Q11 (where the view's context is shown).

This task writes documents only. No code changes.

## User stories

### US1: The operator rules on each decision (P1)

The operator reads four short ADRs, one per decision, and accepts, amends or rejects each.

**Acceptance**:

1. Given the PR, when the operator opens `docs/adr/`, then ADR-0022 to ADR-0025 each state
   one decision with Context, Decision, Consequences and References, in the format of
   `docs/adr/README.md`.
2. Given the operator's verdict on an ADR, when it is recorded, then the ADR's status is
   Accepted (possibly amended) or Rejected, and the index in `docs/adr/README.md` matches.

### US2: The builders have one source of truth (P1)

TASK-90 to TASK-95 build against accepted ADRs instead of a proposal note.

**Acceptance**:

1. Each of the operator's answers 1 to 7 (decision record, round 2 table) appears in the ADR
   it belongs to, quoted as the operator's word.
2. Q1, Q2 and Q11 each have a recorded answer: in an ADR, or as an explicit deferral with the
   interim rule.
3. The capabilities note's status line points to the ADRs, and SPEC.md section 17 is not
   rewritten (it is a design record); the card records the answers.

## Requirements

- **FR-001** Four ADRs, numbered 0022 to 0025, status Proposed until the operator rules:
  1. Capability registry and effect classes (incl. MCP served from the registry and consumed
     at three levels; pass-through after TASK-73).
  2. Core-owned chat tool loop with tool calling as an optional LLM feature; tool results as
     cited live chunks; safety and audit.
  3. Display blocks filled from tool results by reference; diagrams as structured graphs.
  4. Assist profiles per view, UI intents and the view context rule.
- **FR-002** Each ADR cites the accepted ADRs it builds on (0005, 0006, 0009, 0010, 0015,
  0018, 0019, 0021) and does not contradict them; where it extends one, it says so.
- **FR-003** No site-specific value appears (ADR-0002); product names of the operator's
  hardware are not named.
- **FR-004** The ADR index in `docs/adr/README.md` lists the four ADRs.
- **FR-005** The card TASK-89 records the answers to the five open decisions, Q1, Q2, Q11 and
  the verdict on each ADR.
- **FR-006** If an ADR is rejected, the dependent cards (TASK-90 to TASK-95, TASK-102) are
  updated or closed before merge.

## Success criteria

- **SC-001** The operator gives a verdict on each of the four ADRs.
- **SC-002** `pnpm check`, the deny-list and gitleaks pass.

## Out of scope

Any code; the cards' own specs; rewriting SPEC.md.
