# B. Inbox

The daily start: what needs the owner, ranked, with the evidence behind each item.

## UC-B01 Start the day from the Inbox

Actors: Owner; Collectors, Detectors, Scheduler (they file the items)
Goal: "What needs me right now, and what can wait?"
Trigger: Owner opens the app (the Inbox is the landing page).

Scenes:

- **S1 Read the ranked list (main).**
  1. Owner opens `/inbox`. Items are grouped by urgency ("Cannot wait", then later groups), each one
     line: what is wrong in words, the thing it is about, how long it has been so.
  2. Owner reads the top item without opening anything.
- **S2 Nothing needs you.** With every item cleared, the list says "Nothing needs you".
- **S3 See what was checked and is fine.** Owner opens "Quiet: checked and not in the inbox" and
  sees the reads that found nothing.
- **S4 The list updates.** An outside change happens (a VM stops out of band); the new item
  appears without a full reload, or on the next refresh, in the right group.

Rules: R1 (every item rests on facts with a time), R6.
Grounding: `docs/help/inbox.md`, spec 034; e2e `inbox.spec.ts`.

## UC-B02 Open an item and read its evidence

Actors: Owner
Goal: "Why is this here, and is it real?"
Scenes:

- **S1 Evidence beside the list (main).** Owner chooses an item; the evidence view opens beside the
  list (`/inbox/<item>`): the facts with when each was read, why it ranks where it does, links to
  the entity and the report. The list keeps its place.
- **S2 Narrow screen.** The evidence replaces the list; "Back to the list" returns to the same
  scroll position.
- **S3 Item resolved meanwhile.** Owner opens a link to an item that has cleared: "This item is no
  longer in the Inbox".
- **S4 Ask about this.** Owner chooses "Ask about this"; the assistant panel opens with the item as
  context and answers with citations.

Grounding: `docs/help/inbox.md`; e2e `inbox.spec.ts`.

## UC-B03 Snooze or dismiss an item

Actors: Owner
Goal: "Not now" or "not ever, unless it changes".
Scenes:

- **S1 Snooze (main).** Owner opens an item, chooses "Snooze", fills "Snooze until" and "Reason",
  "Confirm". The item leaves the list and returns after the time.
- **S2 Undo at once.** Right after snoozing, "Undo" brings it back.
- **S3 Dismiss.** Owner chooses "Dismiss", gives a "Reason", "Confirm". The item leaves for good.
- **S4 Dismissed item returns when its facts change.** The facts behind a dismissed item change
  (another backup fails); the item returns.
- **S5 Restore from the list.** Owner opens "Snoozed and dismissed" and uses "Undo" on one.
- **S6 Reason required (failure).** Confirm without a reason is refused with the field marked.

After: Audit rows for each snooze, dismiss and undo.
Grounding: `docs/help/snooze-or-dismiss-an-inbox-item.md`; e2e `inbox.spec.ts`.

## UC-B04 Decide a plan from the Inbox

Actors: Owner; whoever proposed the plan (Assistant, Agent, Scheduler)
Goal: "Approve or reject this change without leaving the Inbox."
Before: A plan waits for approval (for example a drill proposed by a schedule).

Scenes:

- **S1 Approve and run (main).** The item opens with the plan block: what it does, three facts,
  "Approve and run", "Approve only", "Reject". Owner chooses "Approve and run"; the block shows
  "Step n of m" and then the result. The item leaves.
- **S2 Approve only, run later.** Owner chooses "Approve only". A new item "Approved, not run:
  <title>" appears under "Cannot wait" with "Run now" and the time the approval lapses. "Run now"
  runs it; the item leaves.
- **S3 Approval lapses.** Owner approves only and waits past the lapse time; the item leaves and
  the plan shows the lapse.
- **S4 Reject.** Owner chooses "Reject"; the plan is rejected; the item leaves.
- **S5 Destructive plan.** A rollback plan's block has no approve or run button, only a link to its
  plan page (R3).
- **S6 Guard-flagged plan.** A plan from a tainted turn shows "Open to review" and no approve
  buttons; "Reject" still works.

Grounding: `docs/help/inbox.md`, ADR-0130; e2e `inbox.spec.ts`.

## UC-B05 Have an agent investigate an item

Actors: Owner; Agent (on the agent runtime)
Goal: "Look into this for me and tell me what you'd do."
Scenes:

- **S1 Investigate (main).** Owner chooses "Investigate"; a run starts; the Automation page Runs
  tab lists it. The run page shows "What it thinks" (hypotheses, the leading one marked), "What it
  did" and, if it proposes a change, the plan under "It proposes this plan".
- **S2 No runtime configured (failure).** With no agent runtime the button leads to "Add one in
  Settings".
- **S3 Agent cannot approve.** The agent proposes a plan; it waits for the owner (R2).

Grounding: `docs/help/investigate-an-inbox-item.md`; e2e `investigator.spec.ts`.

## UC-B06 Declare an incident from an item

Actors: Owner
Goal: "This is a real failure; give it one place."
Scenes:

- **S1 Declare (main).** Owner chooses "Declare incident", fills "Title" and "Severity",
  "Declare". The incident page opens with the item's evidence as members.
- **S2 Suggested.** A critical alert group that has lasted past the suggest time shows "Declare
  incident" as its first action; infra-plane never declares one itself.

Continues in UC-H01. Grounding: `docs/help/declare-an-incident.md`; e2e `incidents.spec.ts`.

## UC-B07 Item kinds the Inbox carries

Each kind below is one scene of the same use case: the item appears for the right reason, says
what is wrong in words, and links to where it is acted on. The script tests each one.

| Scene | Kind                                   | Filed by          | Acted on in            |
| ----- | -------------------------------------- | ----------------- | ---------------------- |
| S1    | Backup missing, overdue or failed      | Collectors        | VM Backups tab         |
| S2    | Check down or flapping                 | Collectors        | entity Health tab      |
| S3    | Heartbeat lapsed / workload idle       | Detectors         | alert group            |
| S4    | Learned baseline dropped               | Detectors         | entity                 |
| S5    | Drift detected on a stack              | Scheduler         | stack Changes tab      |
| S6    | IaC workspace drifted                  | Scheduler         | Drift report           |
| S7    | Image update available                 | Collectors        | `/updates`             |
| S8    | Secret rotation overdue                | Collectors        | `/secrets`             |
| S9    | Certificate, domain or VPN key expiring | Collectors       | Expiry report (Renew)  |
| S10   | Store filling                          | Collectors        | Storage report         |
| S11   | Network routes or DNS out of sync      | Collectors        | service Routes / DNS   |
| S12   | Unknown device found                   | Discovery         | `/estate/devices`      |
| S13   | Drill left something behind            | Drill             | VM Backups tab         |
| S14   | Sandbox could not be closed            | Reaper            | Settings > Sandbox     |
| S15   | Operator must sign in again (delegation) | Gateway         | sign out and in        |
| S16   | Memory note pending or expiring        | Assistant         | `/memory`              |
| S17   | Weekly retrospective (and "stopped")   | Retrospective     | `/retrospective/<id>`  |
| S18   | Schedule's last run failed             | Scheduler         | Automation > Schedules |
| S19   | Host security updates / reboot needed  | Collectors        | Hygiene report         |
| S20   | Plan waiting / approved, not run       | Any proposer      | the plan block         |
