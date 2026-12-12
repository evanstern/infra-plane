# Deviations (spec 075)

Phases 1 to 3 (T001 to T010) are D1 to D12; phases 4 to 6 (T011 to T014) follow from D13. Each entry is a judgment call the spec did not settle, with the reason.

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

- **D13 (T011): the confirm card has no conversation to sit on, so one is made.** A `record`
  operation's confirm card lives on a conversation answer (spec 040), and the Updates page has no
  conversation. `createImageBumpProposer` (core, `image-updates/propose.ts`) makes a one-turn
  conversation owned by the operator who pressed "Open bump PR", with one answered answer that holds
  the pending confirmation (the operation's own preview: summary, diff, note). The page then settles
  it through the existing confirm, cancel and settled-link endpoints, so there is no second confirm
  path. `POST /api/image-updates/:id/bump` (audited `image_updates.propose_bump`, operator only,
  CSRF) returns `{ answerId, confirmation }`. The conversation shows in Ask history as "Open a bump
  pull request for <image> <current> to <candidate>", which is a true record of the action.
- **D14 (T011): the demo model summarises through the existing fake LLM.** `IP_LLM_KIND=fake` is
  already in the demo compose, so no stored summary seed is needed. `createDemoLlm` (llm-fake) now
  recognises the summarizer's system prompt and answers with the bullets of the notes in the
  untrusted envelope, breaking changes first, then security fixes, at most five lines. The notes
  are only quoted; an instruction in them is never followed. The model name shown is `fake`
  (`modelLabel`, as the weekly digest). With no `IP_LLM_KIND` the raw notes are shown cut.
- **D15 (T011): the demo forge holds the declared files.** "Open bump PR" in the demo shows a diff
  against the base branch on the forge (D8), so `createDemoForgeChange` in the demo wiring now also
  holds `DEMO_DECLARED_FILES` (new export of desired-fake: the demo shop and proxy compose files at
  their current revision) on `example/infra` `main`. The demo source's `bump` is
  `{ repo: example/infra, base: main, pathPrefix: "" }` and its desired-state source is the first
  one configured (`IP_DESIRED_STATE=fake`). Without a desired-state source the demo source cannot
  bump and says "Review the update".
- **D16 (T011): checks the file makes at start-up.** Beyond the schema: a `desiredState` names a
  source of the desired-state configuration (`demo-repo` under `IP_DESIRED_STATE=fake`);
  `renovate-pr` needs the history forge (`IP_HISTORY_REPOS` and a token) or the demo; `usernameEnv`
  and `passwordEnv` go together and name set variables; `bump.repo` is in `IP_CHANGE_REPOS` (the
  list every change may target, D8), so a wrong repository stops start-up and does not wait for the
  first press; a `fake` adapter is refused in production. A `fake` adapter in a file takes the first
  desired-state source for its bump.
- **D17 (T011): createApp builds the Q&A ports before the Inbox.** The summarizer needs the model,
  which `buildQaPorts` builds; the Inbox is built next and reads the image-updates service. Moving
  the `qaBase` line earlier changes nothing else (it reads only services built above it).
- **D18 (T011): MCP goldens are unchanged.** No golden test configures an image-update source, as
  none configures a proxy or DNS instance (`list_routes` is in none), so `list_image_updates` is in
  no golden. `UPDATE_GOLDEN=1` twice and `biome format` left every fixture as committed. The tool
  set gating is covered by `tool-sets.test.ts` (T009) and the API test below.
- **D19 (T011): `image_open_bump_pr` is not in the chat's tool set.** The assistant cannot propose
  it in a turn (it is operator-only and not in `CHAT_BASE_TOOL_SET`, T009); the Updates page is the
  way to open one, through D13.

- **D20 (T012): `/updates` is a route, not a top bar section.** SPEC 3.1 does not grow the top
  bar. The page is reached from the Inbox item (its action and the evidence body's "Open on the
  Updates page" link, `/updates?update=<id>` marks the card) and from the stack page's Updates
  section, like `/secrets`. It is not in the user menu either. It declares a view but no assist
  profile (a profile needs a context contract of its own; the assistant already reads
  `list_image_updates`).
- **D21 (T012): the stack's Updates section is a card on the Overview tab.** The data is one read of
  all findings filtered to the stack by the layout loader (`updates` in `StackLayoutData`), so it
  adds no tab and no request per tab. It is left out (null) where no source is configured, and says
  "No image update is pending for this stack." where a source is and nothing is pending.
- **D22 (T012): states without a new pill family (D6 still holds).** A source's state is the existing
  `Node` online/offline badge with the one-word detail (`failed: unreachable (last result kept)`);
  the update type is an outline badge with the word. No design token, contrast pair or gallery
  count changed.
- **D23 (T012): an update used by two stacks shows under each.** The page groups by stack as the
  spec asks; the same card (and its "Open bump PR") then appears in both groups, and either opens
  the one pull request for the update. After a confirm the page reads again, so every copy shows
  "Review pull request".

- **D24 (T013): how the walk was run.** The spec walks the compose demo; here it ran against the dev
  server (`apps/server/dist/dev.js`, `IP_DEV_STORE=memory`, the demo fakes `IP_RUNTIME`,
  `IP_HEALTH`, `IP_CATALOG`, `IP_DESIRED_STATE`, `IP_DEPLOY`, `IP_LLM_KIND`, `IP_FAKE_SOURCE` and
  `IP_IMAGE_UPDATES` set to their fakes) on port 8081 with the fake issuer on 9410, a temporary
  `issuer.localhost` hosts line and a temporary Playwright config with the local Chromium. Three
  tests passed on a fresh server. Like the other walks it runs once per fresh stack: it opens the
  demo's one bump pull request, and a second run finds the item already at "Review pull request".
  The compose demo itself was not started (no Docker here).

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
