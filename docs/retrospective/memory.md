# Retrospective miner: memory

Id: `memory`. Enable with `IP_RETRO_MINERS=memory` **and** turn memory on with `IP_MEMORY`; see
[the retrospective](../retrospective.md) and [memory](../memory/README.md). The design is
`specs/185-retro-memory-miner/`. Notes follow [ADR-0134](../adr/0134-memory-wiki.md): a note is
pending until you accept it, and you always confirm.

The miner only reads the audit log. Filing a finding creates a **pending** memory note that cites
the audit rows it rests on. Nothing reaches memory as accepted: no code in the miner or the runner
accepts a note, and a test asserts it.

With memory off (`IP_MEMORY` unset) the miner's findings are not filed and the run records
`memory: memory-off` among its skipped findings.

## What it counts

Every count is within the run's window (`IP_RETRO_WINDOW_DAYS`). Only operator-initiated rows
count: an agent or a schedule doing the same thing is not a preference.

**Usual input.** For one operation, an input field holds the same value in at least
`IP_RETRO_MEMORY_MIN_REPEATS` succeeded runs, on at least 2 different days, and in at least 80 % of
that operation's runs. Only scalar values count: booleans, numbers, and strings of at most 40
characters with no line break. A field whose name the redaction rule treats as secret (`password`,
`token`, `key`, `secret`, `authorization`, `cookie` and the others in `redact.ts`, plus any name
containing `pass`, `secret`, `token`, `key`, `auth`, `cookie`, `credential`, `private`, `bearer` or
`cert`) is never used, and neither is a value already shown as redacted or one that looks like a
credential. The note reads: "When running vm_start, node is demo-node (5 of 6 runs)."

**Repeated decline.** You rejected plans for the same operation on the same target at least
`IP_RETRO_MEMORY_DECLINE_MIN` times, and approved none for that pair in the window. The note reads:
"vm.stop on vm:900 was declined 3 times." A policy refusal is not a decline; the
[policy hints](policy-hints.md) miner reads those.

**Routine time.** The same operation on the same target succeeded on at least
`IP_RETRO_MEMORY_ROUTINE_MIN` different days, in the same local weekday and hour bucket (plus or
minus one hour). Weekday and hour are read in `IP_TIMEZONE`. **This pattern is off unless
`IP_RETRO_WINDOW_DAYS` is at least 21.** The note reads: "backup_run on vm:900 usually runs on
Monday around 09:00."

Each finding's key is a hash of the pattern, the operation, the field or target and the value or
bucket. Its evidence is the audit rows, newest first, at most 20.

| Variable                      | Default | Meaning                                                     |
| ----------------------------- | ------- | ----------------------------------------------------------- |
| `IP_RETRO_MEMORY_MIN_REPEATS` | `4`     | Runs with the same input value (usual input, 2-1000).       |
| `IP_RETRO_MEMORY_DECLINE_MIN` | `3`     | Declined plans of one operation on one target (2-1000).     |
| `IP_RETRO_MEMORY_ROUTINE_MIN` | `3`     | Days in one weekday and hour bucket (routine time, 2-1000). |

A value outside its range stops start-up with a message that names the variable and
`docs/retrospective.md`.

## What filing does

The wording step (title and body, from the counted facts only) is the same as for every proposal.
Filing then proposes a note through the memory service, as proposer `miner` / `memory`, with the
tags `retro`, the pattern name and `retro-key:<key>`, the audit rows as provenance, and the guard's
memory screen. The note's id is the proposal's result. The note also appears in the Inbox as
"Memory note", as any pending note does.

- A finding that rests on a tainted turn, or whose wording the guard flagged, is filed as a note
  marked "Needs your review". Accept is offered only after you open it.
- A wording the guard blocked is filed blocked: the only choice is Dismiss (the note's Drop).
- A finding is not filed again while an accepted or pending note carries its `retro-key` tag, nor
  for 90 days after the note was dropped.

## Deciding

On the review page, **Accept** and **Dismiss** of a memory proposal are the note's Accept and Drop:
the same confirmation showing the exact note, the same Undo for 15 minutes, the same Open rule for a
tainted note. Deciding on the Memory page shows on the proposal too, because the proposal reads its
state from the note.

## Example

```
IP_MEMORY=git
IP_MEMORY_GIT_DIR=/var/lib/infra-plane/memory
IP_RETRO_MINERS=knowledge-gaps,memory
IP_RETRO_WINDOW_DAYS=28
IP_RETRO_MEMORY_MIN_REPEATS=4
IP_RETRO_MEMORY_DECLINE_MIN=3
IP_RETRO_MEMORY_ROUTINE_MIN=3
```

## How to verify

1. Run `vm_start` on vm 900 with `node: demo-node` four times on two days, as an operator.
2. Choose "Run now" in Settings > Assistant > Weekly retrospective.
3. The review page shows "Usual input: vm_start node is demo-node", and the Memory page lists one
   pending note with that title that cites the same audit rows (`/audit?seq=<n>`).
4. The note is not read back until you accept it. Run again: the same note is not proposed twice.
