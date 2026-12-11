# Implementation Plan: Assistant architecture ADRs

**Spec**: [spec.md](spec.md) · **Task**: TASK-89 · **Branch**: `claude/project-thread-k8jklu`

## Summary

Write four ADRs from the capabilities note, the decision record and SPEC.md section 11, as
Proposed. Put them to the operator. Record the verdicts and merge.

## Technical context

Documents only: Markdown under `docs/adr/`, formatted by Biome (`pnpm exec biome format --write
docs/`), checked by `pnpm check` and `scripts/check-denylist.sh`.

## Sources, in order of authority

1. `docs/decisions/task-96-product-ia.md`, round 2 answers 1 to 7.
2. Accepted ADRs 0005, 0006, 0008, 0009, 0010, 0011, 0013, 0015, 0018, 0019, 0021.
3. `docs/design/assistant/capabilities.md`.
4. `docs/design/product/SPEC.md` section 11 (and §8.2, §10, §17 Q1/Q2/Q11).

## ADR map

| ADR  | Decision                                  | Carries                                                                                                                       |
| ---- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 0022 | Capability registry with effect classes   | Answers 1, 3, 5, 6, 7; Q1 deferred with interim mark; the strongest-effect suggestion rule; `Operation` as the type name       |
| 0023 | Core-owned chat tool loop                 | Optional tool calling (ADR-0006); results as cited live chunks (ADR-0010); limits; safety and audit                            |
| 0024 | Display blocks by reference               | Answer 4; kinds and phases; limits; text fallback; pass-through results as table or text only                                  |
| 0025 | Assist profiles per view and UI intents   | Answer 2; Q11 (adopt the confirmed design's context rule); base set; about 15 tools a turn                                     |

## Constitution check

ADR-0001 (decisions are ADRs, never rewrite an accepted one): these are new. ADR-0002: no site
data. ADR-0004: no slice is built here.

## Gates

`pnpm check`; Biome format on docs; deny-list; operator verdicts (OC-3) before merge.
