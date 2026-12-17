---

name: incident-page
title: Incident page
description: One incident's page: the brief, its four tabs, acknowledging it, adding notes, linking plans, resolving it and the postmortem draft.
kind: page
page: /incidents/:id
related: [declare-an-incident, resolve-an-incident, timeline]
---

# Incident page

An incident is one place for a failure you are working: its alerts and checks, your notes, the
plans you open and, afterwards, a postmortem. An incident has a page and no list; the [[timeline]]
lists incidents.

## What the page shows

At the top is a brief: the title, the state and severity, one sentence on where the incident
stands, and three facts: what it **Touches**, **Since** when, and **Now**, the newest reading.
The buttons of its state are under them.

When a plan linked to the incident waits for approval, or is approved and not run, it shows under
the brief as a plan block with its buttons ([[plan-page]]). A plan that is destructive has no
approve or run button there; open its page.

Four tabs follow, opening on **What happened**: the events in order, with the notes among them;
**Evidence**; **Plans**; and **Postmortem**.

## Opening and closing

An incident starts from an Inbox item: [[declare-an-incident]]. It ends with
[[resolve-an-incident]].

## Acknowledge an incident

Choose "Acknowledge", add a "Note (optional)" and choose "Acknowledge incident".

## Add a note

On "What happened", under the list, write in "Add a note" and choose "Add note". The note joins
the list as an entry, in order with the other events.

## Change what belongs to the incident

On "Evidence" choose "Change what belongs to this incident". The members open in a dialog; remove
one from there.

## Link a plan

On "Plans" pick a plan under "Link an existing plan". Each linked plan is a line with its title and
its state.
