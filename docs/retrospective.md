# Weekly retrospective

A core job reads a window of the audit log once a week, finds patterns in code, and files what it
found as proposals in one Inbox item, `retrospective.weekly`. A model of the `draft` role only
words a proposal. Nothing is accepted automatically. The design is `specs/177-retrospective-miners/`
and [ADR-0127](adr/0127-agent-gateway-and-layer-map.md); the proposals follow
[ADR-0051](adr/0051-knowledge-capture-approval.md) (one confirmation, operator only).

With `IP_RETRO_MINERS` unset nothing runs and nothing is built.

## Configuration

| Variable                         | Default     | Meaning                                                                                                                     |
| -------------------------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------- |
| `IP_RETRO_MINERS`                | none        | Comma-separated miner ids to enable: `knowledge-gaps`, `eval-cases`, `lessons`, `runbook-drafts`, `policy-hints`, `memory`. |
| `IP_RETRO_SCHEDULE`              | `0 6 * * 1` | When a run starts: `M H * * D`, one minute and hour, a weekday 0-7 or `*`.                                                  |
| `IP_RETRO_WINDOW_DAYS`           | `7`         | How far back a run reads audit rows (1 to 90).                                                                              |
| `IP_RETRO_MAX_PROPOSALS`         | `20`        | The most proposals one run files; the best supported come first (1 to 200).                                                 |
| `IP_RETRO_GAP_MIN_QUESTIONS`     | `3`         | Questions on one topic before `knowledge-gaps` proposes it (2 to 100).                                                      |
| `IP_RETRO_LESSON_FIX_WINDOW_MIN` | `60`        | Minutes after a change within which a resolved alert counts as fixed by it (`lessons`).                                     |
| `IP_RETRO_LESSON_MIN_REPEATS`    | `3`         | Repeats before `lessons` proposes a lesson (2 to 100).                                                                      |
| `IP_RETRO_RUNBOOK_GAP_MIN`       | `30`        | Minutes of quiet that end an operator's session (`runbook-drafts`, 1 to 1440).                                              |
| `IP_RETRO_RUNBOOK_MIN_LEN`       | `3`         | Fewest operations in a repeated sequence (`runbook-drafts`, 2 to 8).                                                        |
| `IP_RETRO_RUNBOOK_MIN_COUNT`     | `3`         | Sessions a sequence must repeat in (`runbook-drafts`, 2 to 100).                                                            |
| `IP_RETRO_HINT_DENY_MIN`         | `5`         | Denials of one request (over at least 2 days) before `policy-hints` suggests a permit (2 to 1000).                          |
| `IP_RETRO_HINT_APPROVE_MIN`      | `10`        | Unchanged approvals before `policy-hints` notes an autonomy candidate (2 to 1000).                                          |
| `IP_RETRO_MEMORY_MIN_REPEATS`    | `4`         | Runs with one input value before `memory` proposes a usual-input note (2 to 1000).                                          |
| `IP_RETRO_MEMORY_DECLINE_MIN`    | `3`         | Declined plans of one operation on one target before `memory` proposes a note (2 to 1000).                                  |
| `IP_RETRO_MEMORY_ROUTINE_MIN`    | `3`         | Days in one weekday and hour bucket before `memory` proposes a routine-time note (2 to 1000; needs a 21 day window).        |

The schedule is read in `IP_TIMEZONE`. Only a daily or weekly time of day is accepted (the scheduler
has no other cadence); anything else stops start-up with a message that names the variable. A slot
missed while the app was down is not caught up. The job is also offered to Schedules as
`retrospective.weekly` (effect class `record`) when a miner is enabled.

## What a run does

1. Reads the audit rows after the last row a run verified, no older than the window, and checks
   each row's hash and its link to the one before. A row that fails stops the run: it files
   "Weekly retrospective stopped" in the Inbox under "Cannot wait" and proposes nothing.
2. Each enabled miner turns the rows into findings. A finding cites its audit rows by sequence
   number and hash, carries structured facts built in code, and says whether any source turn was
   tainted.
3. Findings already proposed and still open, or decided within 90 days, are dropped, unless the
   finding now cites at least twice the evidence it had when it was decided.
4. The `draft` model role words each remaining finding from its facts only; without a model, or if
   it fails, a fixed template is used. When the guard is on, the wording is screened and a flag or
   block marks the proposal "Needs your review".
5. One run record and one Inbox item are written, and a `retrospective.run` audit row with the counts.

## Pages

- The review page, `/retrospective/<run id>`, is where the Inbox item's action goes. Each proposal
  shows its wording, its kind and links to the audit rows it cites (`/audit?seq=<n>`), with Accept
  and Dismiss. A proposal marked "Needs your review" has no one-click Accept: open its preview
  first, then accept.
- Settings > Assistant > Weekly retrospective has "Run now", which links to the review page.

## API

All calls are operator-only and each writes one audit row.

- `GET /api/retrospective`: whether it is on, and every run, newest first.
- `GET /api/retrospective/runs/:run`.
- `POST /api/retrospective/run`: "Run now"; the same run as a scheduled one.
- `POST /api/retrospective/runs/:run/proposals/:id/accept` with `{"opened": true}`: a proposal
  marked "Needs your review" is refused (`retro.needs_review`) unless the full preview was opened.
- `POST /api/retrospective/runs/:run/proposals/:id/dismiss`.

Accepts and dismissals are audited with the finding key, the miner and the audit sequence numbers
the proposal cites; never the question or the wording.

## Miners

- [Knowledge gaps](retrospective-knowledge-gaps.md): questions that went unanswered, by topic.
- [Eval cases](retrospective-eval-cases.md): failed answers and turned-down tool calls.
- [Lessons](retrospective/lessons.md): the same operation resolving the same alert again and again.
- [Runbook drafts](retrospective/runbook-drafts.md): the same sequence of operations run by hand in several sessions.
- [Policy hints](retrospective/policy-hints.md): requests denied again and again, and reversible plans approved unchanged every time. A hint is never applied.

- [Memory](retrospective/memory.md): stable facts in the audit log, filed as pending memory notes you accept or drop.

Miners implement the `RetrospectiveMiner` interface in
`packages/core/src/app/retrospective/types.ts` and add one line to `RETRO_MINERS`.
