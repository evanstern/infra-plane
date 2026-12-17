# Tasks: Memory wiki (spec 179)

## Phase 1: Port and adapters

- [x] T001 Contracts (note, provenance, states, API shapes, error codes `memory.*`, Inbox kinds `memory.proposed`, `memory.expiring`), core `MemoryPort`, contract test suite (D1)
- [x] T002 `packages/memory-fake` and `packages/memory-git` (own repo, pending/accepted/expired, one commit per change, optional push with token by env-var name, start-up checks), config `IP_MEMORY*` zod-checked with doc-page errors (D2, SC5)

## Phase 2: Service, retrieval, proposing

- [x] T003 Core memory service: propose with provenance, guard `screenProposal` at stage `memory`, taint; accept/drop/undo (15 min) with versions; expiry tick; audit rows (D4, D5, D6)
- [x] T004 `packages/source-memory` context source over accepted notes; registered when memory is on (D3, SC1)
- [x] T005 Assistant tool `memory.propose` (Cedar `tool:memory.propose`, record group), operator-only API routes, Inbox items with Accept/Drop/Open and Undo (D4, D5, SC2, SC3)

## Phase 3: UI, evals, docs

- [ ] T006 `/memory` page (Accepted, Pending, Expired), Inbox actions, Settings read-only row; web unit tests (findBy for loaded content) (D7)
- [ ] T007 Eval task cases D8 (a)–(d) in `eval:demo` (D8, SC4)
- [ ] T008 Docs (D9), ADR-0134 README row, full gate
