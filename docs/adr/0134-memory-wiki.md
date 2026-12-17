---

number: 0134
title: Memory is a wiki in its own git repository, with pending and accepted notes, always confirmed
date: 2026-12-17
status: Accepted
tags: [memory, knowledge, guard, approval]
---

# ADR-0134: Memory is a wiki in its own git repository, with pending and accepted notes, always confirmed

Settles the memory-wiki open question of ADR-0127. Builds on ADR-0051 (knowledge capture: one
confirmation with Undo) and ADR-0127 decision 6 (the guard only raises the bar). The operator chose
the home and the confirmation rule on 2026-12-17 (agent platform build sweep, checkpoint AP-OC-3).

## Context

ADR-0127 adds a memory layer: short notes the assistant keeps between conversations ("the backup
share is mounted read-only on purpose", "restart the media stack after a kernel update"). Memory is
the easiest place to poison an agent: a note written from a tool result that carried an injected
instruction would be read back into every later turn. ADR-0127 left two questions open: where the
notes live, and whether notes drawn only from the operator's own words may be accepted without a
confirmation.

## Decision

1. **A memory port in core**, with adapters chosen in config and none on by assumption. The first
   real adapter is a **git-backed folder in its own repository**, not a folder inside a knowledge
   engine and not an external memory service (both can be adapters later). A fake adapter serves
   tests and the demo.
2. **Two states on disk: pending and accepted.** A proposed note is written under `pending/`; an
   accepted one moves to `accepted/` in one commit. Dropped and expired notes leave `accepted/`
   (dropped notes are deleted in a commit, expired ones move to `expired/`), so the git history is
   the full record.
3. **Retrieval reads only accepted notes**, through the context-source port (ADR-0015), like any
   other source. Pending and expired notes are never read into a prompt.
4. **Every note is confirmed by the operator, always.** No auto-accept rule, including for notes
   drawn only from the operator's own words. A note from a tainted turn, or one the guard flags,
   needs its full preview opened before it can be accepted. Accept and drop come from the Inbox,
   with Undo, as in ADR-0051.
5. **Every note carries provenance**: who or what proposed it, the conversation and turn, the audit
   rows it cites, the turn's taint and the guard's verdicts. Every note has an expiry.
6. **Only operators accept.** Agents and the assistant may propose; Cedar decides who may propose,
   and accepting is an operator-only operation.

## Consequences

- Memory can be read, diffed, reverted and backed up with ordinary git tools, outside the app.
- An injected instruction can reach memory only through a pending note that an operator read and
  accepted.
- Every note costs one confirmation. If that proves too heavy, a later ADR may add an auto-accept
  rule; this one does not.
- The retrospective's memory miner (TASK-212) proposes notes through the same port.

## References

- ADR-0015, ADR-0051, ADR-0100, ADR-0127, ADR-0133.
- Spec 179 (memory wiki).
