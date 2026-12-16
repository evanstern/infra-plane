# Declutter, phase 7, design round 1: the incident page, and the last screens

Task: TASK-158. Phases 1 to 6 are decided (`docs/decisions/task-158-declutter-*.md`). This is the
last phase of the run-through.

## What is true today

- **The Inbox** and **the Timeline** are built to the confirmed design: a ranked list with an
  evidence pane, and one list of events with filters. Phase 2 already changed both where a plan
  shows. Neither was called busy in the live test.
- **The assistant panel** is built to the confirmed design: a context bar, the conversation, and
  the "Here I can" card when the conversation is empty.
- **The incident page** (`apps/web/app/components/incidents/incident-view.tsx`) is one long page:
  the title, the state, the severity, the entities and who declared and acknowledged it; the
  buttons of the state; then stacked sections: Resolution once resolved, Evidence with a Members
  list under it, Timeline, Notes with its form, Plans with a button for each VM and a form to link
  a plan, and Postmortem once resolved. A linked plan is shown as its id.

## What this round draws

The incident page, twice, whole: **as proposed** and **as it is today**.

- **A brief on top**: the title and the state; one sentence on where the incident stands; what it
  touches, since when, and the reading that shows the problem now.
- **The plan that would fix it is on the page**, as its block with its buttons, as on the run
  page (phase 3).
- **Tabs**: What happened, Evidence, Plans, Postmortem. The page opens on What happened.
- **Notes join the timeline.** A note is an entry of What happened, in order with every other
  event, and the form to add one is under the list.
- **Members move behind a link** on the Evidence tab: "Change what belongs to this incident".

## Questions for the operator

- **Q1.** Tabs for the incident's sections, opening on What happened? (Recommended: yes.)
- **Q2.** Do notes become entries of the timeline, in place of a Notes section of their own?
  (Recommended: yes. One account of the incident, in order.)
- **Q3.** Is the plan that would fix it shown on the incident page with its buttons? (Recommended:
  yes for a plan that is not destructive, by the answers of phases 2 and 3.)
- **Q4.** Do the Inbox, the Timeline and the assistant panel stay as built, with phase 2's
  changes? (Recommended: yes. They are the confirmed design and the live test did not call them
  busy. The other way is a round that redraws them.)
