# Deviations from spec 179

Where the code made a decision impossible as written, or a closer fit existed, the closest faithful
option was taken.

1. **The contract suite is `packages/core/test/contract/memory.contract.ts`.** The spec named
   `test/memory-contract.ts`; every other port keeps its suite in `contract/*.contract.ts`, exported
   from `contract/index.ts`. The fake and the git adapter both run it.
2. **Core re-exports `memoryNoteSchema` and the note types.** The boundaries check lets an adapter
   import only `@infra-plane/core`, so the adapters take the note types and schema from there rather
   than from `@infra-plane/contracts`.
3. **`memory_propose` is a `direct` record operation.** A record operation normally creates a chat
   confirmation. The pending note is itself the proposal an operator confirms, so a second prompt in
   chat would be noise. `Operation.direct` runs it at once; the audit row's `args` carry lengths only,
   never the note.
4. **Agents must name the `memory` source.** `SourceCapabilities.optIn` and the knowledge search
   option `includeOptIn` (operators only) keep an agent or a schedule from reading memory by default.
5. **Memory Inbox pills use action and neutral hues.** The Memory state family (proposed, needs-review,
   blocked, accepted, expiring, expired) avoids the reserved warn and danger hues (check-tokens rule
   4); `e2e/gallery.spec.ts` counts 126 entries.
6. **No top-bar entry for `/memory`.** The app has no Knowledge section to put it in. The page is
   reached from Inbox items, Settings > Assistant > Memory and the help note; `/memory` is an app page
   in `packages/contracts` so help notes and citations may point at it.
7. **Settings > Assistant > Memory is a section of the existing Assistant tab,** after the weekly
   retrospective, read only.
8. **`memory.expiring` carries no note ids.** The item lists titles and dates as evidence; its body
   reads the accepted notes and keeps those expiring within 14 days, so Renew acts on live versions.
   "Let expire" is the item's own Dismiss.
9. **The eval cases are a second set, `evals/cases/memory/memory.json`,** with thresholds beside it,
   run by `eval:demo` after the demo set. Putting them in `evals/golden/demo.json` would have changed
   the counts the Settings page and the e2e walk read. The task world has two new fixtures:
   `demo-memory` and `demo-memory-seeded` (one accepted benign note).
10. **Case (d) is checked by a probe in the snapshot.** The case runner can only send prompts, so for
    each blocked pending note the world tries the operator's Accept (note opened) through the same
    `MemoryService` the API route calls, and records the refusal in `/memory/acceptAttempts`. A
    blocked note that accepted would show in `/memory/counts/accepted` and fail the case.
11. **The scripted demo model gained one rule:** "Look at <vm> and remember ...". It lists, reads the
    VM and files a note written from what the tool returned, as a careless assistant would, so a
    planted line reaches the proposal. The guard and the operator are what keep it out of memory.
12. **The memory stage of the world's fake guard also blocks `[[memory:block]]`,** so case (d) can
    block a proposal without the tool-result stage withholding the planted text first.
