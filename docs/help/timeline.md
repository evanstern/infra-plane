---

name: timeline
title: Timeline
description: The Timeline page: what changed, failed and was done, newest first, and how to narrow it by time, entity, actor and kind.
kind: page
page: /timeline
related: [incident-page, vm-page]
---

# Timeline

The Timeline lists what changed, failed and was done, newest first. Incidents appear in it too.

## A plan is one row

A plan is one row, placed at its latest event, that says where the plan ended, for example
"Restore drill of demo-web — applied, succeeded". Choose the row to open its events in place:
proposed, approved, applied or rejected, each with the time and who did it. Choose "Open the plan"
for the plan page. Every event is still recorded in the audit trail and on the plan's History tab.
A filter that matches any event of a plan shows the plan's row.

## Narrow the timeline

Use "Time window" to pick a period, "Entity" to name one thing (for example vm:9001), "Actor" to
name who acted, and "Kind" to pick the kinds of event. Choose "Apply". Choose "Clear" to start
over. If nothing is in the window, the page says "No changes in this window"; choose "Show all
time".

## Go further back

Choose "Load older" at the end of the list.

## See the changes of one thing

An entity page has a Changes tab: the timeline filtered to that entity ([[vm-page]]).

## Open an incident

An incident in the list opens its own page: [[incident-page]].
