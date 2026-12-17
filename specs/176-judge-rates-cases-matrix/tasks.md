# Tasks: Judge rates, eval cases from conversations, model matrix

## Phase 1: Judge rates

- [x] T001 Calibration cases to `evals/judge/calibration.json` (zod), grown to ≥ 40 per label with near-misses; loader (D1)
- [x] T002 TPR and TNR with Wilson intervals, parse counted apart; `IP_JUDGE_MIN_TPR`/`TNR` with the agreement fallback; stored result; warning names the rate (D2, SC1)

## Phase 2: Make eval case

- [ ] T003 `eval-case-draft` record and contracts; builders from an answered conversation and from a rejected plan or refused call (D3, D5)
- [ ] T004 API and UI: "Make eval case" on Ask history and rejected tool turns; JSON editor with inline validation; add to a writable set with confirm, else download (D3, SC2)

## Phase 3: Model matrix

- [ ] T005 Runner override of one role's model per run, `matrixId` on runs, cancel, role setting untouched (D4)
- [ ] T006 Settings "Compare models" and the side-by-side view (D4, SC3)

## Phase 4: Docs

- [ ] T007 Help notes and `evals/README.md` (D6)
