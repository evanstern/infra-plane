# Retrospective miner: lessons

Id: `lessons`. Enable with `IP_RETRO_MINERS=lessons`; see [the retrospective](../retrospective.md).
The design is `specs/182-retro-lessons-miner/`; accepting follows
[ADR-0051](../adr/0051-knowledge-capture-approval.md) (one confirmation, with Undo).

## What counts as a fix

An alert group (Inbox kind `alert.group`) that closed within `IP_RETRO_LESSON_FIX_WINDOW_MIN`
minutes after a succeeded change on the same target: an applied plan, or a succeeded tool call of
class `change`. The target is the alert's subject, a VM (`vm:<id>`), a stack or a host. The change
must come after the group opened; the latest one before it closed is the fix.

A group is found through the `alerts.intake` audit row of the push that resolved it, so a group that
closed only because the sender went quiet (stale) is not mined.

The pattern is the pair of the alert rule name and the operation, with its target kind: for
example `HighLoad` and `vm_restart` on a VM. Instance values (fingerprints, host names, ids) are
not part of it. The finding's key is a hash of that pair, so the same pattern in a later run is
de-duplicated like any other finding.

## When it proposes

A pattern seen at least `IP_RETRO_LESSON_MIN_REPEATS` times in the window becomes one finding.
Facts: the alert rule name, the operation, the target kind, the repeat count, the targets (names,
at most 10), the median minutes to resolve, and the first and last time seen. Evidence is the audit
rows of each change and of each resolution, at most 20, newest first.

| Variable                         | Default | Meaning                                                              |
| -------------------------------- | ------- | -------------------------------------------------------------------- |
| `IP_RETRO_LESSON_FIX_WINDOW_MIN` | `60`    | Minutes after a change within which a resolution counts (1 to 1440). |
| `IP_RETRO_LESSON_MIN_REPEATS`    | `3`     | Repeats before it proposes (2 to 100).                               |

## What accepting does

Accepting does **not** write the lesson. It opens the lesson capture review, prefilled with a draft
built by code from the facts: "When `<alert>` fires on `<target kind>`, `<operation>` resolved it
`<n>` times (median `<m>` min)." The audit rows it cites are the lesson's sources. The review is a
conversation in Ask holding one pending confirmation; you edit the entry and confirm it, and only
that confirmation writes the lesson. Undo works for 15 minutes as for any lesson. Dismissing keeps
the finding from coming back for 90 days unless it doubles its evidence.

Lesson capture needs a writable knowledge store (`IP_KNOWLEDGE_STORE`, see
[knowledge capture](../knowledge-capture.md)). Without it a lesson finding is not filed and the run
counts it as skipped under `lessons: capture-off`.

A proposal resting on a tainted turn is marked "Needs your review": open the preview before accepting.

## Check that it works

1. Set `IP_RETRO_MINERS=lessons` and `IP_KNOWLEDGE_STORE=fake` (demo) or `akashic`, restart.
2. Let the same alert resolve after the same restart three times within the window, then choose
   "Run now" in Settings, Assistant, Weekly retrospective.
3. Open the review: one proposal, citing the change and resolution rows. Two repeats propose nothing.
4. Accept it: Ask opens with the lesson review. Nothing is in the knowledge store yet. Confirm it,
   find the entry, then Undo it.
