# Spec 161: Stack page: containers open in place; storage, networks and Reconcile in one line each

Card: TASK-189 (after TASK-185, spec 142, merged, and TASK-186, spec 156, which this branch is cut from).
Decision: `docs/decisions/task-158-declutter-estate-pages.md`, round 2. Mock-up:
`docs/design/declutter/phase-4/round-2/index.html` (`src/option.mjs`, the stack page as proposed and as it is
today). Rules: `docs/design/declutter/PHASES.md`.

## What is true on this branch

TASK-185 already gave the stack its brief head (`StackHead`, Deploy as the button, the Actions menu, Needs
you) and the node, service and share pages their heads; TASK-186 gave every kind its tab row (stack:
Overview, Changes, Health, Logs; More: Dependencies, Secrets). This card checks those against the round 2
mock-up and fixes any gap, then rebuilds the stack Overview.

## What is built

1. **Containers.** The stack Overview (`apps/web/app/routes/estate.stacks.$stack._index.tsx`) replaces the
   six-column Workloads table with one-line rows: name, state, health, uptime. A row opens in place
   (`<details>`) to its image, restarts, storage (its mounts) and the existing Restart and Stop buttons
   (same plan-at-the-gate actions as today). This is the only kind of row on the page that opens in place.
2. **Volumes and networks** fold into one line, e.g. "3 volumes, 2 networks", that opens to the two
   existing lists (unchanged content). A volume whose state is unknown says why where the data has a
   reason; never invent one.
3. **Reconcile** is one line that says whether it is on ("Reconcile is on: drift is fixed every …" /
   "Reconcile is off"), opening to its explanation and the existing `ReconcileSwitch`. Absent where it is
   absent today. The Deploy hint, where shown today, stays one line.
4. **A known image update shows in Needs you** in the head (if `updates` is not already folded into the
   head's Needs you, add it there, worded like the other items, linking to where the update is acted on);
   any separate updates block on the Overview goes.
5. **Tab dots for a stack**: the stack layout passes `flags` so Health gets a dot when its checks need
   attention and Changes when drift is found (only where `needsAttention` says so).
6. **Node, service and share Overviews are unchanged.** Verify their heads and tabs match the mock-up's
   rule (brief, Actions menu, five tabs + More); fix only head/tab gaps, never their Overview bodies.

## Acceptance

- SC1. A container is a one-line row that opens to its details and its Restart and Stop buttons (AC1).
- SC2. Volumes and networks, and Reconcile, are each one line that opens (AC2).
- SC3. The node, service and share Overviews are unchanged (AC3).
- SC4. Web tests and e2e walks updated, none skipped; `docs/help` stack notes and SPEC.md (stack page) amended.
- SC5. Gate green.
