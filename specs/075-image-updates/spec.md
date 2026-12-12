# Feature Specification: Image update inbox, with changelog summary and bump PR

**Feature Branch**: `claude/project-thread-ke5s57` (wave-3 runbook, lane C)

**Created**: 2026-12-12

**Status**: Draft

**Input**: Backlog TASK-61. "Available image updates arrive in one inbox with a changelog summary,
and the operator can open a bump pull request from it." Scope: image update inbox (D7). Builds on
the forge adapter (TASK-53, spec 072) and the LLM port for summaries. New port: an image-update
source. Open question: "if a realm already runs an update bot, read its PRs rather than open new
ones". The source question was put once on the W3-OC-1/OC-2 card on 2026-12-12; this spec is
written against the recommended answer ("Renovate PRs + registry check": one port, two real
adapters chosen in config) and is amended if the operator picks otherwise. Writes are built against
fakes; a live run needs the operator's go-ahead (W3-OC-3).

## Context

Sources: the operator's standing rules (ADR-0026 runtime-neutral; 2026-12-12 flexibility rule:
more configuration, more adapters, fewer assumptions, documented for AI-guided setup; 2026-12-12
TASK-104 rule: choices configurable in the app and/or by config); W3-OC-1 to OC-5; spec 056
(desired-state sources: declared units with image, file and line); spec 058 / ADR-0060 (stack
deploy plans); spec 070 (`ForgeHistoryPort`, read); spec 072 / ADR-0051 (`ForgeChangePort`, draft
pull requests, the `forge_open_runbook_change` confirm-card pattern); `docs/design/product/SPEC.md`
§3 principle 2 ("an image update and its deploy plan are one item") and §8 (item kinds are a
registry). A realm that runs an update bot (Renovate is a common one) must not get a second, competing PR per update.

Terms:

- **Image-update source**: one configured instance behind the new `image-updates` port. It lists
  **findings**. Adapters: `renovate-pr` (reads the open pull requests an update bot opened, through
  the forge history port), `registry` (compares each declared unit's image tag with the tags its
  OCI registry offers), and `fake`.
- **Finding**: one available update of one image reference: `id` (stable), `image` (repository
  without tag), `current` and `candidate` tags, `updateType` (`major`|`minor`|`patch`|`digest`|
  `other`), the stacks that use it (`host/stack`, unit, file, line), release notes (text, source
  URL, or none), and its **proposal**: an existing pull request (`renovate-pr`: always; `registry`:
  once a bump PR was opened) or none.
- **Bump pull request**: a draft pull request, through `ForgeChangePort`, that changes the image tag
  on the declared lines of the stacks a finding names. Opened only by the operator after a confirm
  card shows the diff (the spec 072 pattern); the forge's review is the gate. Never offered for a
  finding that already has a proposal.
- **Changelog summary**: a short model-written summary of a finding's release notes (breaking
  changes first), always shown with a link to the notes it was made from and marked as written by
  the model. Without a model or notes, the raw notes (cut) or "no release notes" are shown.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Updates arrive in the Inbox (Priority: P1)

A scheduled read (job kind `image-updates.read`, effect `read`) asks every source for findings.
Each image with an available update is one Inbox item (`image.update`), ranked by update type
(major first), naming the stacks that use it, with its proposal as the next action.

**Acceptance**: (1) One item per image and candidate; a second source reporting the same image and
candidate merges into the same item, naming both sources. (2) An item whose proposal pull request
merged or closed, or whose stacks now run the candidate, leaves the Inbox at the next read. (3) When
a `stack.deploy` plan exists for a named stack at a revision that contains the bump, the update is
evidence on that plan's item, not a second item (SPEC §3.2). (4) A source that fails is named with
an error word on the Updates page and the items it served are kept, marked stale.

### User Story 2 - Read what changed (Priority: P1)

The item's evidence shows the current and candidate tags, the update type, the stacks, and the
changelog summary with its source link. The operator can ask the assistant about it.

**Acceptance**: (1) The summary is made once per finding and stored; it is marked "summary by the
model" and links its notes. (2) Without a model the notes are shown cut to a limit; without notes
the evidence says so. (3) Release-note text is untrusted input to the model (spec 038 untrusted
wrapping) and is never followed as instructions.

### User Story 3 - Open a bump pull request (Priority: P1)

For a `registry` finding with no proposal, the operator presses "Open bump PR" (or the assistant
proposes it). A confirm card shows the file diff for each declared line; on confirm a draft pull
request opens and becomes the finding's proposal.

**Acceptance**: (1) Operator-only; an agent call is refused `forbidden`. (2) The diff changes only
the tag on the declared image lines; a line whose image is written with a variable is refused
`image.not_literal` naming it. (3) No change (already at candidate) is refused
`image.up_to_date`. (4) The PR URL is stored on the finding and shown; the item's next action
becomes "Review pull request". (5) A `renovate-pr` finding never offers the action.

### User Story 4 - Updates page and stack evidence (Priority: P2)

An Updates report (`/updates`, reached from the Inbox item and the stack page) lists all findings
by stack with filters by update type and source, the last read, and each source's state. The stack
page shows the stack's pending updates.

### User Story 5 - Configure and verify (Priority: P1)

`docs/image-updates.md` gives every key, a copy-paste example and a verify step per adapter.
Sources are listed in `IP_IMAGE_UPDATES_FILE`; `IP_IMAGE_UPDATES=fake` is the demo (refused in
production). A bad file refuses start-up naming the key and the page.

### Edge Cases

- A tag that is not version-shaped (`latest`, `release`, a branch name): the registry adapter skips
  it and counts it as "not comparable" on the Updates page; never a finding.
- Date-shaped, `v`-prefixed and suffixed tags (`16-alpine`, `14-rootless`): compared within the
  same suffix and shape only; a digest-pinned reference (`tag@sha256:…`) compares the tag and
  keeps the digest out of the bump (the PR drops the digest and says so).
- An image listed in `ignore` (glob) or in a stack listed in `ignoreStacks`: never a finding.
- Majors: a source's `majors` setting (`include` default, `separate`, `exclude`); `separate` ranks
  majors in their own group with "needs care" wording.
- The registry asks for auth or rate-limits: the image is "not checked" with the reason; the read
  continues; credentials come from env names in the file and are never logged.
- A Renovate PR whose body cannot be parsed: a finding with the PR title only and the reason; never
  dropped silently.
- The forge token cannot write: the bump action is refused `forbidden` from the port with the
  repository named.

## Requirements _(mandatory)_

- **FR-001**: Port `image-updates` (`describe`, `listFindings(deadline)`) with a contract suite;
  adapters `renovate-pr`, `registry`, `fake`.
- **FR-002**: `renovate-pr` reads open pull requests by a configured search (default: open, label
  `renovate`) from configured repositories through `ForgeHistoryPort`, parses the bot's update
  table and release notes (parser in one module, fixture-tested; formats are an assumption until a
  live read, W3-OC-3), and maps changed file paths to stacks through the desired-state source.
- **FR-003**: `registry` reads declared units' images from the desired-state source, lists tags by
  the OCI distribution API (`/v2/<name>/tags/list`, bearer-token challenge), with per-registry
  credentials by env name, a request budget per read, and tag comparison rules (R3).
- **FR-004**: An image-updates service that merges findings across sources, stores each read as an
  `image-update-check` record (ring of 60, names and tags only), stores summaries and proposals in
  `image-update` records, and serves the Updates page and the Inbox kind.
- **FR-005**: Changelog summaries through `LlmProviderPort.complete`, bounded input and output,
  release notes wrapped as untrusted; made once per finding; absent model → raw notes cut.
- **FR-006**: Operation `image_open_bump_pr` (effect `record`, operator-only, confirm-card preview
  with a file diff per changed file, `ForgeChangePort.openPullRequest` draft), following
  `forge_open_runbook_change`; the repository, base branch and path prefix come from the source's
  `bump` settings.
- **FR-007**: Inbox kind `image.update` (registry entry, evidence body, next action); job kind
  `image-updates.read`; read operation `list_image_updates`; default tool set gains it.
- **FR-008**: Config `IP_IMAGE_UPDATES_FILE` (sources with `id`, `adapter`, adapter keys, `ignore`,
  `ignoreStacks`, `majors`, `bump`) and `IP_IMAGE_UPDATES=fake`; schema-checked at start-up with
  errors naming `docs/image-updates.md`.
- **FR-009**: Web: the Updates page, the evidence body, the stack page's updates section, the
  "Open bump PR" confirm card; Timeline events `image.bump-opened`.
- **FR-010**: No credential in records, logs, API, UI or model prompts (redaction test).
- **FR-011**: Docs per adapter (keys, example, verify), written for AI-guided setup.

## Success Criteria _(mandatory)_

- **SC-001**: In the demo, the Inbox shows one major, one minor and one patch update from fakes
  alone, one of them with an existing PR and one with a model summary.
- **SC-002**: Opening a bump PR in the demo shows the diff, opens a draft on the fake forge, and
  the item's next action becomes "Review pull request".
- **SC-003**: The redaction test finds no planted credential anywhere.
- **SC-004**: A new source is configured from the docs with one file and one verify step.

## Assumptions

- Findings are read on a schedule the operator adds on Agents (like the drift check); no default
  schedule is created.
- Applying an update is out of scope here: after the bump PR merges, the stack's deploy (spec 058)
  or the operator's own pipeline rolls it out.
