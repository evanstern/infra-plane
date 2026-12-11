# Product, design round 2: amendment

Task: TASK-96. Written 2026-12-11 on the operator's word ("pivot and/or plan a pivot to add the
new grounding to its plans"), after the first round-2 build (`cca21da`) and before the round is
shown. Two things reached `main` while round 2 was being built, and the round must stand on them:

1. **The assistant capabilities design**: `docs/design/assistant/capabilities.md` and cards
   TASK-89 to TASK-95 (PR 38). It is a proposal until TASK-89 ratifies it. The mock-up draws it as
   proposed and names the open decisions; it does not settle them.
2. **Backup proof is built** (TASK-39, spec `specs/030-backup-proof`, PR 37): the `/backups` and
   `/backups/:key` pages, the families `Restore proof` and `Backup flag` in
   `packages/ui/src/lib/states.ts`, and the components `backup-badges`, `backup-row`, `size-trend`
   and `proof-form`.

This amendment changes the round-2 brief where the two disagree with it. Where it is silent, the
brief stands.

## A. The panel follows the capabilities design

1. **Assist profile per view.** Each screen's panel content comes from one declared profile: id,
   context (ids), tools, intents, suggestions, preamble. Show this as data in the mock-up source
   (one profile object per screen in the fixture) and make it visible in the product through a
   small disclosure in the panel, "Tools here", listing the view's tools first and the base set
   after, each with its effect class.
2. **Four effect classes replace the round-2 tool kinds.** `read` (no mark), `ui` ("this view":
   acts on the page, writes nothing), `record` ("asks first": infra-plane's own records, one
   confirm in chat), `change` ("makes a plan"). Starting an agent run is not classified by the
   proposal: keep the chip, and list it on the overview as an open question for TASK-89.
3. **Record writes confirm in chat; they are not plans.** Snooze, dismiss, label and acknowledge
   use a **Confirmation** block in the conversation: what will be written, every record listed,
   the reason field, Confirm and Cancel, then a settled line with "Undo" while it is reversible.
   Replace the "Snooze updates until Monday" plan stub with "Snooze the drift item until Monday"
   as a record confirm. This is open decision 1 of the proposal; draw the recommendation.
4. **Changes show the plan block in chat.** The proposal's `plan` display is the plan card with
   the approve guard, inside the conversation. The round-2 brief kept approval on the plan page
   so that the raw change is always in view (TASK-86). Reconcile them this way and present it on
   the overview as the operator's call:
   - The plan block in chat is the built plan card in one column: summary, target, blast radius,
     the raw change (diff and command) in a collapsed section that shows its first lines, and
     "Open full size".
   - A **non-destructive** plan can be approved in the block once the raw change section has
     been opened. A **destructive** plan shows the amber band and no approve control in chat:
     "Destructive. Review and approve on the plan page."
   - Draw both: plan-0041 (non-destructive) on the Inbox, and a destructive example (rollback of
     `vm-example-02` to a snapshot) on the service page.
5. **Display blocks by phase.** Draw phase 1 as the normal case: `table`, `entity`, `log`, `plan`,
   `steps`. Keep `chart`, `diff` and `diagram`, add `stat`, and label phase 2 on the overview
   only. Every block: a caption, the handle's source as a citation, a one-column layout, "Open
   full size", and the cap line when it applies ("Showing 200 of 1,240 rows. Open the full page
   with this filter."). New canned turns: an `entity` pair on Coverage ("Compare wiki with dns"),
   a `log` block on the agent run or service page (capped at 500 lines), a `stat` block on the
   Inbox summary.
6. **Context chip in the prompt field.** The chips move from the panel header into the prompt
   input, removable there. The "Now looking at" line in the conversation stays.
7. **UI intents.** `ui.select`, `ui.filter`, `ui.highlight`, `ui.navigate`, plus group and sort
   where the view declares them. Draw: Inbox group (kept), Coverage "Where are the gaps in
   Restore-tested?" highlighting those cells and filtering the rows with a "Clear" control on the
   page, service page "Show the last 5 backups" switching to the Backups tab, Timeline filter
   (kept).
8. **Tool results are cited evidence.** A sentence that rests on a tool result carries a citation
   chip whose card names the capability, the target and its age ("hypervisor.vm_status,
   vm-example-03, 20 s ago"). The sources line lists live sources beside documents.
9. **Audit.** Anything the assistant did for the operator shows the operator's actor tag with
   "via assistant". Draw it on one Timeline row and in the settled line of a confirmation.
10. **Design-system additions.** Add to the overview's section: the Tool row (already drawn as
    the tool-call row; rename), Confirmation, Suggestion chip, the display blocks, and chart
    tokens. For chart tokens propose the minimum as aliases of existing values (series 1 accent;
    a second series and a threshold), and report them.

## B. Backups follow what is built

1. Read `specs/030-backup-proof/spec.md`, `packages/ui/src/components/ds/backup-*.tsx`,
   `size-trend.tsx`, `proof-form.tsx` and the two routes. The Backups report and the service
   page's Backups tab in the hybrid are those built screens inside the hybrid's shell, not the
   round-1 drawing.
2. Drop the proposed `Backup` and `Proof age` families, the Sparkline and the Age meter from the
   proposed additions. Use `Restore proof` and `Backup flag` as built, with their icons and
   rungs. The matrix cells for Backed up and Restore-tested map to the built states; say how on
   the overview. Fix-4's icons for Backup missing and Proof none are no longer needed.
3. Inbox items about backups use the built flag labels ("no backup", "verification failed",
   "proof stale").
4. Snapshots exist; TASK-64 is now snapshot delete and the risky-action guard. The plan page's
   snapshot guard stays as drawn.

## C. Round-2 weak spots fixed in the same pass

1. **Docked panel squeezes the Estate pages.** When the panel is docked and the window is under
   1600 px, the tree is hidden, not reduced to icons; a "Tree" button beside the breadcrumb opens
   it as a drawer. At 1600 px and wider both show. Add 1600 to the checked widths.
2. **Grouping keeps the rank headings.** A group sits under the heading of its most urgent
   member, and shows how many items it holds.
3. **At 390 the sheet hides the page.** Add a minimised state: the sheet collapses to a bar above
   the tab bar ("Assistant · Inbox") so the page is visible; a view action minimises the sheet by
   itself and the bar says what changed, with "Undo".
4. **`SquareDashed`** for Coverage gap: replace it with an icon that reads at 14 px.

Still shown as trade-offs, not fixed: overlay covers the subject and closes on navigation; the
panel is not offered on the Ask screen; two ways in.

## Form

Same files, same rules as the brief (fragment-only state, self-contained, tokens only,
placeholders only). The overview gains: "What changed in this pass", the open decisions (the five
in the capabilities proposal, in-chat approval, starting a run, landing page, docked or overlay),
and which roadmap cards each drawn element belongs to (TASK-90 to TASK-95, TASK-46, TASK-86).
