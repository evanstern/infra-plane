# Spec 160: VM overview: what runs here and the disk in one line each

Card: TASK-187 (after TASK-185, spec 142, merged; built on TASK-186, spec 156). Decision:
`docs/decisions/task-158-declutter-estate-pages.md`. Mock-up: `docs/design/declutter/phase-4/round-1/index.html`,
"VM overview" as proposed and as it is today (`src/option.mjs`). Rules: `docs/design/declutter/PHASES.md`.

## What is built

1. **What runs here.** The VM Overview (`apps/web/app/routes/estate.vms.$vmid._index.tsx`) opens with a
   "What runs here" list: one line per stack on the VM, with its state mark, the stack name (a link to
   the stack page), its running count in words ("2 of 2 containers running") and its top flag, if any
   (e.g. a pending plan, an update, unhealthy). Data comes from what the estate already knows about the
   VM's stacks (the tree / inventory the layout or the Estate tree uses); no new API unless none exists.
   With no stacks: "Nothing is known to run on this VM." A row is a link, not an open-in-place row.
2. **The disk in one line.** "38 of 64 GB used · grew 7 GB in 30 days" (words from the disk history the
   Disk use card already reads), a `<details>` that opens to the existing disk chart ("Show the chart").
   The growth phrase is left out when there is too little history.
3. **The State card goes**: its facts are in the head's brief (TASK-185). Any fact the State card showed
   that the head does not (check against the head's facts and Details) moves into the head's Details
   list, so nothing is lost. A "Check this VM" card, if still present, goes (it is in the Actions menu).
4. **Tab dots for a VM** (spec 156 left them unfed): the VM layout passes `flags` to the frame so the
   Health tab gets a dot when the VM's checks are failing or unhealthy and the Backups tab gets a dot when
   the VM has a backup flag (no backup, stale, unproven, failed check). Source: the VM's own tree flag(s)
   or the data the layout already loads; a flag only produces a dot when `needsAttention` says so.
5. Any other cards on the Overview that the mock-up does not draw stay below, unchanged.

## Acceptance

- SC1. The Overview shows the stacks as one-line rows and the disk as one line that opens to the chart (AC1).
- SC2. The State card and the Check this VM card are gone, with nothing lost (AC2).
- SC3. The VM's Health and Backups tabs show a dot when, and only when, they need attention.
- SC4. Web tests and e2e walks updated (none skipped); `docs/help/vm-page.md` and SPEC.md (VM Overview) amended.
- SC5. Gate green.
