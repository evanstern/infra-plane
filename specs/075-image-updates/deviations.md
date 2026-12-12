# Deviations (spec 075)

Phases 1 to 3 (T001 to T010). Each entry is a judgment call the spec did not settle, with the reason.

- **D1 (T007): where `ignore`, `ignoreStacks` and `majors` apply.** The adapters list every update
  they find; the service applies each source's filter (`applyFilter` in core) so the three settings
  behave the same for every adapter. `ignoreStacks` entries are globs matched against `host/stack`
  or the bare stack name. `prerelease` is the one setting an adapter itself needs (the registry
  adapter takes it as an option), because it decides which tag is the candidate.
- **D2 (T005): an unparseable bot pull request.** Spec says "a finding with the PR title only and
  the reason". The port needs an image and two tags, so the adapter reports image
  `<owner/repo>#<n>`, current `unknown`, candidate `pr-<n>`, update type `other`, the pull request
  as proposal, and the title plus the reason in the notes text. A package a Renovate pull request
  names that no declared unit uses and whose type column is not an image type (an npm dependency in
  the same repository) is skipped without a trace: it is not an image update.
- **D3 (T007): the `image-update` record holds the finding.** `data-model.md` lists `id`,
  `summary`, `proposal`, `resolvedAt`. To keep findings across reads and restarts (stale handling
  needs the last good finding) the record also holds the finding as last read (notes cut to 12 000
  characters and redacted), `seenBy`, `staleSources`, the bump pull request (`bump`: proposal,
  branch, time, actor) and an `open` flag the Inbox query filters on. Still names, tags and notes
  only; no credential. A source's own proposal is in `finding.proposal`; the one from our bump is in
  `bump.proposal`; the finding shows the source's first.
- **D4 (T007): a bump pull request's state.** The service takes an optional `forge`
  (`getPullRequest`) and, on each read, looks at the state of an open bump pull request it opened;
  one that merged or closed ends the finding. Without it a merged bump leaves the item only once
  the declared tag moves (the registry adapter then stops reporting it).
- **D5 (T009): ranking by update type.** The Inbox fixes a group per kind (spec 034 D6) and ranks by
  age inside it, so `image.update` is `when-you-can` and ranks by first sighting. "Major first" is
  carried by the Updates list (`mergeFindings` sorts by type) and by each item's `rankReason`
  ("major update (needs care)" when the source's `majors` is `separate`). Phase 5's Updates page
  groups by type.
- **D6 (T009): pill.** The item uses the existing state family `Drift` / `drifted`. A dedicated
  "Update" pill family needs design tokens and contrast pairs in `packages/ui` (phase 5).
- **D7 (T009): `canBump` and `needsCare` on the view.** `ImageUpdateView` gains `canBump` (no
  proposal and a source with bump settings and a desired-state source) and `needsCare`
  (`majors: separate` on a source that reported it), plus `absorbedBy` (the pending deploy plan
  that carries it). The Inbox action reads `canBump`: "Open bump PR", else "Review pull request"
  (a proposal), else "Review the update" (`/updates`).
- **D8 (T009): bump repository must be in the forge's list.** `image_open_bump_pr` refuses a
  `bump.repo` that is not in `OperationServices.forgeChange.repos` (the list spec 072 says every
  change may target), `bad-input`. The file diff is shown against the base branch on the forge; a
  file missing there (a wrong `pathPrefix`) is refused `not-found`; a file that differs from the
  checkout is noted, and the pull request carries the checkout's text with the new tag (R6 reads at
  the source's current revision). When the source gives no line (the desired-fake gives `null`)
  the edit finds the lines by scanning for the image.
- **D9 (T009): update types of date tags.** A date-shaped tag moving to a later date, and a
  pre-release becoming its release, are `other`; only version-shaped tags are major, minor or
  patch. `build` (a fourth part) counts as patch.
- **D10 (T009): `list_image_updates` is an untrusted envelope.** Release notes and summaries are
  third-party or model text, so the result is `{ untrusted: true, source, content }` (spec 053 D6).
  The REST API of phase 4 serves the plain shape.
- **D11 (T010): the redaction test lives in `apps/server`.** It needs the registry adapter, the
  desired-state fake, the memory store and the core together, and `apps/server` is where the spec
  074 redaction test lives. That is why `apps/server/package.json` and its `tsconfig.json` already
  list the three new adapter packages (workspace links only; the lockfile diff adds nothing else).
  The summarizer also redacts the model's reply (`redactSecrets`), since a model can echo text.
- **D12 (T004): a core re-export.** Adapters import only `@infra-plane/core`, so the neutral nouns
  a finding is built from (`ImageUpdateType`, `ImageUse`, `ImageNotes`, `ImageProposal`,
  `ImageNotChecked`) are re-exported as types from `ports/image-updates.ts`.

## What phase 4 must wire

- `IP_IMAGE_UPDATES_FILE` (`imageUpdatesFileSchema` in contracts) and `IP_IMAGE_UPDATES=fake`
  (`createDemoImageSource`; its demo stacks match `createDemoDesiredState`, host
  `docker-example-01`, stacks `shop` and `proxy`). A bad file refuses start-up naming the key and
  `docs/image-updates.md`; `fake` is refused in production.
- One `ImageSourceInstance` per configured source: `renovate-pr` needs the `ForgeHistoryPort` and
  the desired-state source named by `desiredState`; `registry` needs the desired-state source and
  the registries' credentials resolved from the env names (`usernameEnv`, `passwordEnv`) at start,
  passed as `registries: [{ host, username, password }]`; `bump` plus the source's desired-state
  port make a source bumpable; `filter` from `ignore`, `ignoreStacks`, `majors`; `prerelease` and
  `releaseNotes` go to the registry adapter. `plainHttp` is for tests only and never comes from
  configuration.
- The service: `createImageUpdatesService({ store, sources, summarizer, forge, absorb })`.
  `summarizer` is `createImageSummarizer({ llm, model })` when a model is configured (`model` is
  the name shown with the summary). `forge` is the forge history port (bump pull request state).
  `absorb` is `{ pending, declaredText }`: pending `stack.deploy` plans (`planId`, `host`, `stack`,
  `revision` from the plan target) and the stack's declared files at that revision joined as text.
- Put the service on `OperationServices.imageUpdates` and into `createInboxService({ imageUpdates })`;
  `OperationServices.forgeChange` must list the `bump.repo` of each bumpable source (D8).
- Register the job kind `createImageUpdatesReadJob(service)` with the scheduler (not in
  `JOB_KINDS`, as `network.read`), and `createImageUpdatesEventSource(service)` with the timeline.
- Routes `GET /api/image-updates`, `/api/image-updates/:id`, `/api/image-update-checks?limit=`
  (`imageUpdatesResponseSchema`, `imageUpdateViewSchema`, `imageUpdateChecksQuerySchema`); error
  codes `image.*` map through `GateError`. Regenerate the MCP goldens once the service is wired
  (`list_image_updates` joins the default and investigator sets when configured).
- Record types `image-update-check` and `image-update` are already in `RECORD_TYPES`, the record
  store union and the start-up capability check.
- Phase 5: `/updates`, the evidence body, the stack section and the confirm card read
  `ImageUpdateView`; an "Update" pill family if wanted (D6); the Timeline row icon for
  `image.bump-opened` is already in `timeline-row.tsx`.
