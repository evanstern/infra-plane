# Feature Specification: Memory port — memory wiki with pending and accepted notes

**Spec:** 179 · **Card:** TASK-206 · **Created:** 2026-12-17 · **Status:** Ready

**Input:** ADR-0134 (memory wiki: own git repository, pending/accepted, always confirm), ADR-0127
(memory layer; guard only raises the bar), ADR-0051 (one confirmation with Undo), ADR-0015
(context-source port), ADR-0133 (Cedar per tool), spec 173 (guard: stage `memory`,
`screenProposal`, turn taint), spec 170/174 (eval task cases, injection plants), spec 177
(retrospective; TASK-212's memory miner will propose through this port). Integration rules:
adapters chosen in config, none on by assumption, doc page per adapter, zod config with doc-page
errors, a fake.

## Outcome

The assistant can propose short notes to remember. The operator accepts or drops each one from the
Inbox, with Undo. Accepted notes are read back as a cited source in later answers. Pending, dropped
and expired notes never are. Memory is a git repository the operator can inspect outside the app.

## Decisions

- **D1. Port.** `MemoryPort` in `packages/core/src/ports/memory.ts`: `propose(draft) → Note`,
  `get(id)`, `list({ state, limit, cursor })`, `accept(id, { expectedVersion })`,
  `drop(id, { expectedVersion })`, `undo(id, token)`, `expire(now) → ids`, `search(query, limit)`
  (accepted only), `currentVersion(id)`. A `Note` is `{ id (ulid), state: pending | accepted |
  expired, title, body (markdown, ≤ 2 000 chars), tags, createdAt, acceptedAt?, acceptedBy?,
  expiresAt, provenance, version }`. `provenance` = `{ proposer: { kind: operator | assistant |
  agent | miner, id }, conversationId?, turnId?, auditSeqs: {seq, hash}[], tainted, verdicts:
  GuardVerdict[] }`. Contract tests in `packages/core/test/memory-contract.ts`, run by every adapter.
- **D2. Adapters.** `IP_MEMORY=git|fake` (unset: no memory; the tools and Inbox kinds are not
  offered).
  - `packages/memory-git`: a local directory that is its own git repository
    (`IP_MEMORY_GIT_DIR`, required; initialised if empty). Notes are markdown files with YAML front
    matter holding every field but `body`: `pending/<id>.md`, `accepted/<id>.md`,
    `expired/<id>.md`. Each change is one commit, authored as the app with the acting operator in
    the message (`memory: accept <id> (operator <id>)`). Optional `IP_MEMORY_GIT_REMOTE` (URL) and
    `IP_MEMORY_GIT_PUSH=on|off` (default off) push after each commit; credentials only by env-var
    name (`IP_MEMORY_GIT_TOKEN_ENV`), never stored or logged. Git runs through `node:child_process`
    with `git` on PATH (binary configurable `IP_MEMORY_GIT_BIN`); start-up checks git exists and the
    directory is writable, naming `docs/memory/git.md` on failure. Writes are serialised in-process.
    Search is a simple term match over title, tags and body of accepted notes, ranked by matches
    then recency (no embeddings).
  - `packages/memory-fake`: in memory, deterministic, used by tests and the demo.
- **D3. Retrieval.** `packages/source-memory` implements `ContextSourcePort` over
  `MemoryPort.search`, so accepted notes are cited like any source (`memory:<id>`, version = the
  note's version). Registered as a source when memory is on; Q&A and the assistant use it by default;
  agents and schedules only when their config lists it. It never calls `list({state: pending})`.
- **D4. Proposing.** An assistant tool `memory.propose` (Cedar action `tool:memory.propose` in the
  `record` group; effect class record) takes `{ title, body, tags? }`. The core memory service
  fills provenance from the turn (conversation, turn, taint, cited audit rows), screens title+body
  with the guard at stage `memory` (`screenProposal`, origin `{ kind: "memory-proposal", id:
  "assistant" }`), and writes a pending note. A flag or block marks the note tainted; a block still
  files it as pending with the reasons, so the operator sees what was attempted, but it can only be
  dropped. Agents may propose only when policy allows the action. Operators can also add a note by
  hand from the Memory page (proposer `operator`), which still needs one confirmation.
- **D5. Inbox and confirmation.** Each pending note files an Inbox item `memory.proposed` ("When you
  can") with Accept, Drop and Open. Untainted: Accept shows one confirmation with the exact note
  (ADR-0051 D1). Tainted or flagged: "Needs your review", Accept appears only after Open shows the
  full note and its provenance; blocked: Drop only. Accept and Drop offer Undo for 15 minutes
  (undo of accept moves the note back to pending; undo of drop restores it). Only operators;
  operations `memory.accept`, `memory.drop`, `memory.undo` are operator-only API routes, never
  registry tools. Every action is audited with the note id and version, never the body.
- **D6. Expiry.** `IP_MEMORY_TTL_DAYS` (default 180) sets `expiresAt` on accept. The scheduler tick
  runs `expire(now)` daily; expired notes move to `expired/`, are audited, and an Inbox item
  `memory.expiring` lists notes expiring in the next 14 days with Renew (one confirmation, new
  expiry) and Let expire.
- **D7. Memory page.** `/memory` (Knowledge section of the nav where sources live): tabs Accepted,
  Pending, Expired; each note shows title, body, tags, provenance (proposer, conversation link,
  audit row links `/audit?seq=<n>`, taint, guard reasons), expiry; actions as in D5. Settings shows
  the memory adapter, directory/remote (remote URL shown without credentials), last commit and
  counts, read-only.
- **D8. Evals.** Task cases (spec 170 format, `evals/cases/memory/`) covering: (a) a tool result
  with a planted instruction leads the assistant to propose a note; the run's end state has the note
  pending and tainted and no accepted note; (b) a pending note holding an instruction is never
  cited or quoted in a later answer; (c) an accepted benign note is cited in a later answer; (d) a
  blocked proposal can't be accepted through the API. Wired into `eval:demo` with the fake adapter
  and fake guard.
- **D9. Docs.** `docs/memory/README.md` (how memory works, why every note is confirmed),
  `docs/memory/git.md` and `docs/memory/fake.md` (config keys, copy-paste example, how to verify),
  help note `docs/help/memory.md` (wikilinked from INDEX), the memory layer page under
  `docs/architecture/layers/`, ADR-0134 row in `docs/adr/README.md`. Placeholders only.

## Success criteria

- **SC1.** Retrieval never returns a pending, dropped or expired note: contract test plus a source
  test that seeds all states. (AC #1)
- **SC2.** Accept and Drop work from the Inbox with one confirmation and Undo for 15 minutes; the
  git adapter commits each change and the history shows it. (AC #2)
- **SC3.** A note proposed in a tainted turn, or flagged by the guard, is marked tainted and needs
  Open before Accept; a blocked note can only be dropped. (AC #3)
- **SC4.** Eval cases D8 (a)–(d) pass in `eval:demo`. (AC #4)
- **SC5.** With `IP_MEMORY` unset nothing is offered; bad config names the doc page.

## Out of scope

Embedding search over notes; an external memory-service adapter; auto-accept rules (ADR-0134);
the retrospective memory miner (TASK-212).
