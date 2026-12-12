---

number: 0051
title: Knowledge capture is approved by one confirmation with Undo
date: 2026-12-12
status: Accepted
tags: [knowledge, approval, records, forge]
---

# ADR-0051: Knowledge capture is approved by one confirmation with Undo

Amends ADR-0011 decision 8 for knowledge writes only. ADR-0011 stays Accepted and unchanged;
ADR-0009 and ADR-0022 are untouched.

## Context

ADR-0011 decision 8 says a lesson or decision is written to the knowledge engine "after operator
approval through the plan → approve → apply gate (ADR-0009)", and that a runbook change becomes a
proposed pull request through a version-control adapter. ADR-0009 built that gate for actions on
the infrastructure: a plan is stored, expires, is invalidated when its target drifts, and an
apply needs an approval another step recorded.

A lesson or decision does none of that work. It changes no machine, can be deleted again, and the
operator who writes it has just read the conversation it comes from. Record writes asked for in
chat already settle through one confirmation that lists what will be written and offers Undo
for 15 minutes (spec 040, ADR-0022 decision 6). Running a plan for a note adds two steps and a
stored plan nobody needs, so capture would be used less, and knowledge would stay in chat. A
runbook change is different again: its approval already exists on the forge, as a pull request
review, and a second approval inside infra-plane would only repeat it.

Spec 072 asked how a captured lesson or decision is approved (decision card W3-OC-1); the
recommended answer, one confirmation card with Undo, was taken.

## Decision

1. **D1. Lessons and decisions: one confirmation, with a preview and Undo.** The operations
   `knowledge_capture_lesson` and `knowledge_capture_decision` are `record` operations
   (ADR-0022). The confirmation shows the exact entry: title, body, tags and source links, and
   for a decision its context, options, choice and reasons. Confirming writes it to the
   knowledge store once. The write declares an inverse (`knowledge_undo_capture`, which deletes
   the entry by its URN), so Undo works for 15 minutes like any record write. There is no plan,
   no stored approval and no expiry beyond the confirmation's own.
2. **D2. This replaces the plan gate for knowledge writes only.** ADR-0011 decision 8's first
   bullet no longer applies to lessons and decisions. Everything else in it holds: they are
   born in their final home, the knowledge store, and are never drafted into another store
   first. Writes to the infrastructure (VMs, stacks, mounts, drills) keep the plan → approve →
   apply gate of ADR-0009 unchanged.
3. **D3. Runbook changes are draft pull requests, and the forge's review is the gate.**
   `forge_open_runbook_change` is a `record` operation whose confirmation shows the file diff
   (the existing `diff` display payload). Confirming opens a draft pull request, through the
   forge-change port, against a repository from a configured list. Nothing merges from
   infra-plane. The confirmation offers no Undo and says so: to withdraw the change, close the
   pull request on the forge. The pull request body links back to the conversation.
4. **D4. Research items are inbox items.** On an abstained answer, `inbox_open_research` opens
   an item of the kind `research.open` in the Inbox, holding the question, the sources searched
   and the abstain reason. It writes infra-plane's own record, on the operator's own click, so it
   needs no further confirmation; it is dismissed like other items. Asking twice for the same
   question of the same conversation opens one item.
5. **D5. All of them are operator-only.** No agent key is offered these operations (they are in
   the operator-only list, in no agent or chat tool set), and each refuses an agent actor when
   run. An agent that learned something reports it (an agent report); the operator decides what
   becomes knowledge.
6. **D6. Every capture is audited.** The audit entry of each call carries the conversation id
   and, on success, the created record URN (lessons and decisions), the pull request URL
   (runbook changes) or the item id (research). Undo is a second audited call.
7. **D7. Drafting is assistance, never authority.** The model drafts the entry from the answer
   records of the conversation, keeping citations as links; the sources of a draft come from the
   answers' own handles, never from model text. The operator edits the draft; what is confirmed
   is the edited entry, shown exactly as it will be written.

## Consequences

- Capturing a lesson takes two clicks and a visible preview. A mistaken capture is undone in one
  click for 15 minutes; after that the entry is deleted in the knowledge engine itself.
- `record` now includes two writes that leave infra-plane's own store: the knowledge engine's
  entry and a forge's draft pull request. ADR-0022 defines `record` as infra-plane's own
  records, and a four-class registry is kept; these two are held to the record class's
  confirmation because neither changes infrastructure, and each is bounded by what its target
  owns: a deletable entry, or a draft pull request a reviewer must merge. A future write that
  does change infrastructure never takes this path.
- The forge token needs Contents write and Pull requests write on the configured repositories
  only; a deployment that does not configure them hides the runbook kind.
- The knowledge store and the forge are ports with adapters (ADR-0005): Akashic and GitHub
  first, a fake of each for tests and the demo.
- Knowledge captured this way is a record infra-plane defines and a store owns (ADR-0011
  decisions 1 and 3); its URN, `urn:infra-plane:lesson:<uuid>` or `urn:infra-plane:decision:<uuid>`,
  survives a change of engine.

## References

- ADR-0005 (ports and adapters), ADR-0009 (gate writes at the tool), ADR-0011 (record
  ownership, decision 8), ADR-0022 (capability registry and effect classes).
- Spec 072 (knowledge capture), spec 040 (confirmations with Undo), spec 070 (forge history).
