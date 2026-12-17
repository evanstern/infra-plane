---

name: stack-page
title: Stack page
description: One stack's page: its containers, storage and networks, Reconcile, and the actions it offers.
kind: page
page: /estate/stacks/:stack
related: [vm-page, plans-and-approval, inbox, timeline]
---

# Stack page

The head of a stack page is a short brief: the name and its state, one sentence about where it runs
and how many of its containers are up, and three facts. "Deploy" is the one button in the head; the
"Actions" menu holds "Restart" and "Stop" for a stack with one container, and "Explain this stack".
Under the head, "Needs you" lists the stack's open [[inbox]] items and any image update infra-plane
knows of for the stack; each one links to where you act on it. It is absent when there is nothing.

A stack page shows four tabs: Overview, Changes, Health and Logs. A **More** menu holds Dependencies
and Secrets. A tab appears only when it has something to show. A small dot on Health means a check
needs attention; a dot on Changes means drift was found.

## Containers

The Overview lists each container as one line: its name, state, health and how long it has run. Click
a line to open it in place. It shows the image, how many times the container restarted, the volumes
it mounts, and the "Restart" and "Stop" buttons. Each button makes a plan; nothing runs until you
approve it. See [[plans-and-approval]]. This is the only kind of line on the page that opens to
act on something.

## Storage and networks

One line says how many volumes and networks the stack has, for example "3 volumes, 2 networks", and
whether all are in use. Open it to see the two lists: each volume with the containers that mount it,
and each network with the containers that joined it. The line is absent when the host does not
report either.

## Reconcile

One line says whether Reconcile is on or off. Open it for the switch and what it does: when a
scheduled check finds the stack drifted, a deploy plan is proposed and waits in the [[inbox]]. Nothing
is applied until you approve it. The line is absent where drift checks are not set up.
