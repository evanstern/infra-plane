# Spec 142: The entity head — a brief, Needs you, Console plus an Actions menu

Card: TASK-185. Decision: `docs/decisions/task-158-declutter-estate-pages.md` (head, Q1).
Mock-up: `docs/design/declutter/phase-4/round-1/index.html` (VM page, proposed vs as built; sources in
`docs/design/declutter/phase-4/round-1/src`). Shared rules: `docs/design/declutter/PHASES.md`.

## What is built

1. **The head is a brief** in the shared frame (`apps/web/app/components/shell/entity-frame.tsx`):
   the name and the state pill, one sentence built from the entity's data (never a model), and up
   to three key facts. A kind declares its sentence and facts through the frame's props.
   - VM: facts CPU, memory and disk, each with a small bar (value / max, words beside the bar).
     Sentence e.g. "Running on node-a for 12 days. 3 stacks run here." built from VM status,
     node, uptime and the stacks the VM hosts.
   - Node, stack, service, share, engine, device: a sentence and the facts they already show in
     the head today, cut to three; their sentences are built from the same loader data.
2. **Details one click away.** VMID, uptime, the lock and other identifiers sit behind a
   "Details" disclosure in the head. A lock also shows in the head as a pill, only when there is one.
3. **Needs you.** Under the head, a short list of the entity's open Inbox items (title + one fact,
   linking into the Inbox item). Absent when there are none. Use the Inbox API filtered by entity
   (add a filter if none exists).
4. **Console plus Actions.** On a VM the six buttons become Console (primary when the console
   capability is on) and an Actions menu holding Shut down or Start (by state), Reboot, Back up
   now, Check this VM, Explain this VM. Every item does exactly what its button did: actions are
   still plans at the gate. Other kinds: their first button stays a button and the rest move to the
   Actions menu (the stack's Deploy is TASK-189).
5. Accessibility: the menu is a Radix/shadcn DropdownMenu with a labelled trigger; the bars have
   text equivalents.

## Acceptance

- SC1. The VM head shows the brief and two controls as the mock-up has them, at 1440 and 390, light
  and dark (screenshots).
- SC2. Needs you lists the entity's open Inbox items and is absent when there are none.
- SC3. Every action of the old VM buttons is reachable from the Actions menu and still produces a plan.
- SC4. Web unit tests for the head, the menu and Needs you; e2e walks that clicked the old buttons
  are updated to open the menu; `pnpm check` green.
