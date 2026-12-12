# Feature Specification: Ask the history

**Feature branch:** `claude/project-thread-k8jklu` · **Card:** TASK-50 · **Spec:** 070
**Status:** Draft. Open questions asked by decision card (W3-OC-1): which forge first
(recommended: GitHub, Forgejo second); overlap with Akashic (recommended: ADRs and board tasks
stay in Akashic, the new source adds commits and pull requests). Built on the recommended
answers.

## Context

Answers cite documents through context sources (ADR-0007, ADR-0010). Akashic already indexes
the committed markdown of configured repositories, which includes ADRs and Backlog.md task
files, on one branch. Nothing reads the trail of change: commits and pull requests. So "why is
this configured like that?" can cite the ADR but not the pull request that made the change or
the commit that carried it. The design places these citations in Ask, the assistant panel and
from an entity's Changes tab (docs/design/product/SPEC.md §14.5), with no new screen and no
design-system additions.

## Outcome

"Why is this configured like that?" answers cite the ADR and board task (from Akashic) and the
pull request and commit trail (from the new history source).

## Design decisions for this spec

- **D1. A forge-history port.** `ForgeHistoryPort` in core: search commits, search pull
  requests, get a commit, get a pull request, each bounded by a deadline. A commit carries its
  sha, message, time, author handle, and changed paths (capped). A pull request carries its
  number, title, body, state (open, merged, closed), merge commit, times, labels, and changed
  paths (capped). The port is vendor-neutral: GitHub, Forgejo and others are adapters.
- **D2. First adapter (operator's pick, recommended): GitHub.** `packages/forge-github` reads
  the REST API (`search/commits`, `search/issues` with `type:pr`, `repos/{o}/{r}/commits/{sha}`,
  `repos/{o}/{r}/pulls/{n}` and its files) with a read-only token. The base URL is configurable
  so a GitHub Enterprise host works. Forgejo is a later card (TASK-50 follow-up, same port).
  A fake adapter (`packages/forge-fake`) serves the demo and tests.
- **D3. A history context source.** A core adapter turns any `ForgeHistoryPort` into a
  `ContextSourcePort` named `history` (kind `document`, version basis `exact`): a commit's
  version is its sha; a pull request's version is its head sha plus updated time, so a later
  push marks a citation stale. Search fans out to commits and pull requests, ranks by the
  forge's own relevance, and returns at most 10 hits. Item text lists the changed paths, so an
  answer can tie a pull request to the ADR or task file Akashic returns.
- **D4. Overlap with Akashic (operator's pick, recommended).** ADRs and board tasks keep
  coming from Akashic; the history source never returns file contents, only commits and pull
  requests. No board source is added.
- **D5. Configuration.** `IP_HISTORY_REPOS` lists `owner/name` pairs (comma-separated) and
  switches the source on; `IP_GITHUB_TOKEN` holds the token (from Vaultwarden through the
  deployment's environment, never in the repo); `IP_GITHUB_API_URL` defaults to the public
  API. Validated at startup with shared error codes. `IP_FAKE_SOURCE=true` adds the fake
  history source with demo commits and pull requests.
- **D6. Untrusted text.** Commit messages and pull request bodies are written by anyone with
  push or comment rights. They enter answers only as source text in the existing chunk
  envelope, are length-capped, and are never treated as instructions; a test proves an
  instruction in a PR body does not change the answer's rules.
- **D7. Changes tab.** The assist profile for an entity's Changes tab adds a suggestion chip
  "Why is it configured like this?" and routes the history source with the entity's name in
  the query. No new screen.
- **D8. Limits.** Deadlines as for other sources; a 60-second in-memory cache of search
  results per query; a GitHub rate-limit reply makes the source report `failed` for that turn,
  not an error to the user.

## User stories

1. As the operator, when I ask why something is configured as it is, the answer cites the pull
   request and commit that changed it, next to the ADR and task.
2. As the operator on an entity's Changes tab, I can ask the same question in one tap.
3. As the operator configuring a deployment, I list the repositories to read and give a
   read-only token, and the Sources line shows `history`.

## Functional requirements

- FR-001 `ForgeHistoryPort` with the four reads of D1, zod-validated results.
- FR-002 GitHub adapter per D2 with a configurable base URL; contract tests against recorded
  fixture replies (placeholder owners and repos only).
- FR-003 Fake adapter and demo data; `IP_FAKE_SOURCE=true` turns it on.
- FR-004 History context source per D3, including `currentVersion` and stale detection.
- FR-005 Configuration per D5; startup fails with a clear code when a repo entry is malformed
  or the token is missing while repos are set.
- FR-006 Untrusted-text handling per D6, with a test.
- FR-007 Changes-tab suggestion chip per D7.
- FR-008 Rate limits and deadlines per D8.
- FR-009 The demo golden set (spec 068) gains a history case citing a demo pull request;
  `pnpm eval:demo` passes.
- FR-010 docs: `docs/sources.md` (or the existing sources doc) explains the history source,
  its variables and the token's minimum scopes, written so an AI-guided setup can follow it.

## Acceptance criteria

1. On the demo, "Why is demo-web configured like this?" cites a pull request and a commit from
   the history source, alongside a document.
2. The Changes tab offers the history question and its answer cites the history source.
3. The GitHub adapter passes its contract tests; configuration is validated at startup.
4. An instruction inside a pull request body does not change how the answer is written.

## Out of scope

- Forgejo and other forges (later adapters on the same port).
- Issues and review comments (a later card if wanted).
- Any write to a forge (TASK-53 adds writing).
- Live runs against the real GitHub account: build uses fakes and fixtures (W3-OC-3).
