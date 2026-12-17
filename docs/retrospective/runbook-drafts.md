# Retrospective miner: runbook drafts

Id: `runbook-drafts`. Enable with `IP_RETRO_MINERS=runbook-drafts`; see
[the retrospective](../retrospective.md). The design is `specs/183-retro-runbook-drafts/`; the
runbook format is [executable runbooks](../runbooks.md) (ADR-0074) and accepting follows
[ADR-0051](../adr/0051-knowledge-capture-approval.md) (one confirmation).

## What it looks for

Operations you ran by hand, in the window: audit rows with an operator actor, outcome succeeded,
for operations a runbook cell may name. Agent and schedule runs are not counted.

Rows are grouped into **sessions** per operator. A gap longer than `IP_RETRO_RUNBOOK_GAP_MIN`
minutes starts a new session. Reads stay in a session only between two changes.

A **sequence** is the ordered list of operation ids with their argument shapes (argument names and
the target kind, never values). Contiguous sequences of `IP_RETRO_RUNBOOK_MIN_LEN` to 8 operations
that occur in at least `IP_RETRO_RUNBOOK_MIN_COUNT` different sessions are proposed. A sequence
needs at least one change. The longest sequences win, and a shorter one is counted only on steps no
longer sequence took. A sequence already covered by an existing runbook (every operation is a cell,
in the same order) is skipped.

| Variable                     | Default | Meaning                                        |
| ---------------------------- | ------- | ---------------------------------------------- |
| `IP_RETRO_RUNBOOK_GAP_MIN`   | `30`    | Minutes of quiet that end a session (1-1440).  |
| `IP_RETRO_RUNBOOK_MIN_LEN`   | `3`     | Fewest operations in a sequence (2 to 8).      |
| `IP_RETRO_RUNBOOK_MIN_COUNT` | `3`     | Sessions a sequence must repeat in (2 to 100). |

Facts: the operation ids in order, the session count, the operators, the targets (at most 10) and
example argument values from the most recent occurrence. A value that looks like a secret is never
kept. Evidence is the audit rows of up to three occurrences, newest first, at most 20.

## What accepting does

Accepting does **not** open a pull request. It opens the Runbook change review in Ask, prefilled: the
first configured repository, base `main`, a suggested path `runbooks/<name>.md`, the draft file, and
a pull request title and description citing the audit rows. You read the diff and confirm; only that
confirmation opens a draft pull request, and the forge's review decides it.

The draft is a title, a one-line purpose for you to write, a parameter block (each example value as
a parameter to fill), and one `infra-plane` cell per operation. Secret-looking and nested arguments
are left for you to fill in.

Runbook change capture needs a forge repository (see [knowledge capture](../knowledge-capture.md)).
Without one a finding is not filed and the run counts it as skipped under
`runbook-drafts: capture-off`.

## Check that it works

1. Set `IP_RETRO_MINERS=runbook-drafts` and configure a forge repository (demo: the fake forge).
2. Run the same three-step sequence on a VM in three separate sessions (more than 30 minutes
   apart), then choose "Run now" in Settings, Assistant, Weekly retrospective.
3. Open the review: one proposal citing the audit rows. Two sessions propose nothing.
4. Accept it: Ask opens with the Runbook change review. No pull request exists yet. Confirm it and
   open the draft pull request on the forge.
