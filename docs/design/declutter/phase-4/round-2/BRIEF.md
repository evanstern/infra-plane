# Declutter, phase 4, design round 2: the stack page, and the other entity pages

Task: TASK-158. Round 1 settled the entity page on the VM:
`docs/decisions/task-158-declutter-estate-pages.md`.

## What is true today

- **The stack page** (`apps/web/app/routes/estate.stacks.$stack.tsx`, `._index.tsx`): the name, "on
  <host>", and the buttons Explain and Deploy (plus Restart and Stop when the stack has one
  workload). Up to six tabs. The Overview opens with the Reconcile card (a switch and two
  sentences), then an Updates card when an update is known, then Workloads as six columns with
  Restart and Stop on every row, then a table each for Volumes and Networks.
- **The node page**: the shared head, up to five tabs, and an Overview of the VMs table and the
  templates.
- **The service page**: the shared head and an Overview already written as short sections of one
  or two sentences: Purpose, Where it runs, Backups, Checks, Coverage.
- **The share page**: the shared head, four tabs, and an Overview of a facts card, the capacity
  chart and the client mounts table.

## What this round draws

The stack page, whole and with the estate tree, twice: **as proposed** and **as it is today**.

- The head is the brief of round 1: the state, one sentence, three facts (containers, version,
  last deploy). Deploy stays a button; the rest is in the Actions menu.
- Four tabs and More: Overview, Changes, Health, Logs; Dependencies and Secrets under More.
- A container is one line that opens to its image, its restarts, its storage and its Restart and
  Stop buttons. It is the only row on the page that opens to act on something.
- Volumes and networks are one line that opens.
- Reconcile is one line that says whether it is on, with its explanation and the switch on click.
- A known update is an item in "Needs you", where the deploy plan is.

The node, service and share pages are not drawn. Their Overviews are short already, and the head
and the tab bar they share are settled and carded (TASK-185, TASK-186). Question Q3 asks whether
that is enough.

## Questions for the operator

- **Q1.** A container as one line that opens to its details and its Restart and Stop buttons?
  (Recommended: yes. The cost is one more click before a restart.)
- **Q2.** Volumes, networks and the Reconcile switch each folded to one line that opens?
  (Recommended: yes.)
- **Q3.** Do the node, service and share pages take the new head and tabs and keep their Overview
  as built? (Recommended: yes. The other way is a round that redraws each of them.)
