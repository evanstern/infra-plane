---

number: 0063
title: Image-updates port, with Renovate pull requests and a registry check
date: 2026-12-12
status: Accepted
tags: [architecture, ports, inbox, forge, images]
---

# ADR-0063: Image-updates port, with Renovate pull requests and a registry check

## Context

Spec 075 (TASK-61) raises available image updates in the Inbox with a changelog summary, and lets
the operator open a bump pull request from it. A realm that already runs an update bot must not get
a second, competing pull request per update. The operator's standing rules apply: ADR-0005 (ports
and adapters), ADR-0009 (gate every write), ADR-0026 (runtime-neutral), the 2026-12-12 flexibility
rule (more configuration, more adapters, documented for AI-guided setup), and W3-OC-3 (writes are
built against fakes; no live run without the operator's go-ahead). The pieces already exist:
`ForgeHistoryPort` (spec 070), `ForgeChangePort` (spec 072), `DesiredStatePort` (spec 056),
`LlmProviderPort` (ADR-0006) and the untrusted envelope (spec 038, 053).

## Decision

1. **One read port, `ImageUpdateSourcePort`** (`describe`, `listFindings(deadline)`), with three
   adapters chosen per source in configuration: `renovate-pr` (reads the bot's open pull requests
   through the forge-history port and maps changed paths to stacks through the desired-state
   port), `registry` (compares each declared unit's tag with the tags an OCI registry offers) and
   `fake`. A finding is one image, its current and candidate tags, the update type, the declared
   lines that use it, release notes when known, and its proposal (an existing pull request) when
   there is one. Adapters throw only `PortError`; a rate-limit reply is an `ImageRateLimitedError`.
2. **A pull request found is a proposal; never a second one.** A `renovate-pr` finding always has a
   proposal and never offers the bump action. A `registry` finding has none until the operator
   opens a bump pull request, which then becomes its proposal.
3. **Tag comparison lives in the core**, in one module: a tag is `[v]MAJOR[.MINOR[.PATCH[.BUILD]]]
   [-suffix]` or a date; candidates share the prefix, part count and suffix; anything else is "not
   comparable" and never a finding. Pre-release words are never candidates unless configured.
4. **The service merges across sources.** Item identity is `image@candidate`; sources reporting the
   same pair merge into one finding. Reads are stored as `image-update-check` records (a ring of
   60, names and tags only) and each finding's summary and bump proposal as `image-update` records.
   A source that fails keeps its last findings, marked stale.
5. **Summaries are the model's, bounded and marked.** One `complete` call per finding, release
   notes cut and wrapped as untrusted input, the output cut; stored with the model name and the
   notes hash; shown with a link to the notes and the words "summary by the model".
6. **The one write is a draft bump pull request**, through `ForgeChangePort`, operator-only, after a
   confirm card that shows the file diff. It changes only the tag on the declared lines, refuses a
   line written with a variable, and the forge's review is the gate. Nothing merges here.
7. **Surfaces.** Inbox kind `image.update`, job kind `image-updates.read` (effect `read`), read
   operation `list_image_updates`, record operation `image_open_bump_pr`, Timeline event
   `image.bump-opened`, error codes `image.up_to_date`, `image.not_literal`, `image.has_proposal`,
   `image.unknown`.
8. **No credential anywhere.** Registry and forge credentials are named by environment variable in
   the deployment file (`IP_IMAGE_UPDATES_FILE`) and never stored, logged, returned or put in a
   prompt.

## Consequences

- A site configures one file; `docs/image-updates.md` says how, with a verify step per adapter.
- Renovate and Dependabot body formats are an assumption until a live read (W3-OC-3); the parser is
  one module with fixtures.
- Applying an update stays out of scope: after the bump pull request merges, the stack's deploy
  (spec 058) or the operator's own pipeline rolls it out.

## References

- Spec 075 (`specs/075-image-updates/`); ADR-0005, ADR-0006, ADR-0009, ADR-0026, ADR-0051, ADR-0062.
