# Tasks: Retrospective miners

## Phase 1: Interface and runner

- [ ] T001 Types (`RetrospectiveMiner`, `Finding`, `AuditWindow`), config `IP_RETRO_*` zod-checked with doc-page errors (D1, D2, SC1)
- [ ] T002 Runner: window by seq with chain verification (broken chain stops the run with an Inbox item), de-dup by key with the 90-day rule, max proposals, schedule and Run now (D2, D3, D6)
- [ ] T003 Wording through the draft role from facts only, template fallback, guard `screenProposal` at stage memory, taint (D4, D5)
- [ ] T004 Filing: one `retrospective.weekly` Inbox item with Accept, Dismiss, Open evidence (links to Audit rows); tainted proposals need opening; audit rows and spans (D5, D6, D9, SC4)

## Phase 2: Miners

- [ ] T005 Knowledge-gap miner; accept opens a research item (D7, SC2)
- [ ] T006 Eval-case miner; accept creates an `eval-case-draft` (D8, SC2, SC3)

## Phase 3: Docs

- [ ] T007 Help note, per-miner docs pages, layer pages (D10)
