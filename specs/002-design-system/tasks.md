# Tasks: Design system — Signal

**Input**: [spec.md](spec.md), [plan.md](plan.md), decision record
[`docs/decisions/task-9-design-direction.md`](../../docs/decisions/task-9-design-direction.md)

**Precondition**: TASK-7 is merged to `main`. Merge `origin/main` into `task-9-design-system`
before T001.

**Tests**: the token check, the guard tests and the gallery screenshots are required by the
spec (SC-001, SC-002, SC-004, SC-005).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an unfinished task).
- **[Story]**: the user story the task serves (US1–US6).

---

## Phase 1: Setup (Shared Infrastructure)

- [x] T001 Merge `origin/main` into the branch after TASK-7 merges, and confirm `apps/web` builds and `pnpm check` passes before any change
- [x] T002 [P] Copy `inter-var.woff2`, `geist-mono-var.woff2` and their OFL licence texts from `docs/design/design-system/fonts/` to `apps/web/public/fonts/`
- [x] T003 [P] Add `@tanstack/react-virtual` to `apps/web` for log windowing

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: tokens, fonts, themes, the state table and the token check. Every story needs them.

- [x] T004 Write `apps/web/app/styles/fonts.css` with `@font-face` for Inter and Geist Mono, `font-display: swap`, and `ui-sans-serif` / `ui-monospace` fallbacks
- [x] T005 Write `apps/web/app/styles/tokens.css`: light and dark `[data-theme]` blocks, using round-1 option B values with the ladder values in `docs/design/design-system/ladder.json` (mid rung, dark solids); map every token through Tailwind 4 `@theme`
- [x] T006 Write `apps/web/app/styles/contrast-pairs.json` declaring every text pair (4.5:1) and graphic pair (3:1) the components use
- [x] T007 Write `apps/web/app/lib/states.ts` with the state table from plan.md (family, state, icon, label, hue, rung)
- [x] T008 Port round-1 `contrast.mjs` to `scripts/check-tokens.mjs`; add the rung-gap check (1.4:1 adjacent, 2.5:1 pale to solid, both themes), the colour-reservation check, the state-table rules, and the stray-literal check; add it to `pnpm check`
- [x] T009 Run `scripts/check-tokens.mjs` against the ladder values; change a value only if a check fails, and record why; commit its report
- [x] T010 Implement theme resolution in `apps/web/app/lib/theme.ts`: system default, persisted explicit choice, a cookie read by the root loader, and an inline script that sets `data-theme` before paint
- [x] T011 Add a theme toggle to the app shell in `apps/web/app/shell.tsx`
- [x] T012 Replace the shadcn default palette in `apps/web/app/app.css` with the tokens; confirm stock shadcn components still render in both themes

**Checkpoint**: both themes render; the token check passes; fonts load from the app's own origin.

---

## Phase 3: User Story 1 - Read state at a glance (Priority: P1) 🎯 MVP

- [x] T013 [P] [US1] Draw the half-circle and three-quarter-circle icons on Lucide's 24-unit grid in `apps/web/app/components/ds/icons.tsx`
- [x] T014 [US1] Write tests first, then implement `status-badge.tsx`: icon, label and rung from `states.ts`; unknown values render neutral with the raw label and a development warning
- [x] T015 [US1] Implement `stale-marker.tsx` and the badge's stale variant with "last confirmed <time>"
- [x] T016 [US1] Build the gallery route `apps/web/app/routes/design.tsx` (operator sign-in required) showing every state in both themes, plus a greyscale strip

**Checkpoint**: the gallery shows all 28 state entries in both themes and in greyscale.

---

## Phase 4: User Story 2 - Tell operator from agent (Priority: P1)

- [x] T017 [US2] Write tests first, then implement `actor-tag.tsx`: operator (solid square avatar with initial), agent (hexagon outline with key name), anonymous (dashed circle with label); truncate long names with a tooltip
- [x] T018 [US2] Add actor tags to the gallery

---

## Phase 5: User Story 3 - Approve a destructive plan safely (Priority: P1)

- [x] T019 [US3] Write tests first for `approve-guard.tsx`: approve is disabled until acknowledgement; the guard resets on plan version, status, expiry or route change; `⌘↵` does nothing on a destructive plan; no single click or key press approves
- [x] T020 [US3] Implement `approve-guard.tsx` per plan.md "Approve guard behaviour"
- [x] T021 [US3] Implement `plan-card.tsx`: status, actor tag, raw action and target, ordered steps with step badges, drift fingerprint, expiry countdown, approver identity; for destructive plans the amber band, the amber loss list and the guard
- [x] T022 [US3] Add destructive and non-destructive plan cards to the gallery

---

## Phase 6: User Story 4 - Read raw technical text (Priority: P2)

- [x] T023 [P] [US4] Implement `log-stream.tsx`: line numbers, timestamps, tail following that pauses when the operator scrolls up, tail indicator, copy action, windowed rendering
- [x] T024 [P] [US4] Implement `audit-row.tsx` and the integrity banner (intact and broken, first broken row highlighted)
- [x] T025 [US4] Add a mono utility that applies Geist Mono with `tabular-nums` and `slashed-zero`; use it for URNs, tool arguments, hashes and logs

---

## Phase 7: User Story 5 - See live versus last-known data (Priority: P2)

- [x] T026 [US5] Implement `citation-chip.tsx` in four states, with a Radix hover card that also opens on keyboard focus (snippet, source, version, last-updated, stale badge, link to the original)
- [x] T027 [US5] Add the citation chips to the gallery with the round-1 fixture answer

---

## Phase 8: User Story 6 - Recognise the product (Priority: P3)

- [x] T028 [P] [US6] Draw the wordmark SVGs in `apps/web/public/brand/`: full colour, monochrome, planes-only mark, favicon
- [x] T029 [US6] Implement `wordmark.tsx` and place it in the shell and the sign-in page; set the favicon

---

## Phase 9: Adoption

**Purpose**: no anchor component ships unused (FR-020), except the citation chip.

- [x] T030 Move the inventory page onto `status-badge`, `stale-marker` and the mono utility
- [x] T031 Move the plan review page onto `plan-card` and `approve-guard`
- [x] T032 Move the task-log view onto `log-stream`
- [x] T033 Move the audit log and plan history onto `audit-row`, `actor-tag` and the integrity banner
- [x] T034 Search `apps/web/app/routes` for stock badges or hand-written state labels; replace any left (exception 2026-12-09: node online/offline, VM lock and agent-key Active/Revoked keep stock badges; the state table has no family for them — operator decision in the PR)

---

## Phase 10: Polish & Cross-Cutting Concerns

- [x] T035 Add a Playwright test that screenshots the gallery in both themes and asserts no request leaves the app's origin for fonts (SC-005)
- [x] T036 Write `docs/design/design-system/README.md`: tokens, rungs, the state table, each component's use, and how to run the token check
- [x] T037 Run `pnpm check`, `bash scripts/check-denylist.sh` and the quickstart walk of spec 001 in both themes
- [x] T038 Re-ground: run `/grounding-wiki:wiki-update` if `docs/wiki/` exists by then (N/A 2026-12-09: no `docs/wiki/` in the repo)
