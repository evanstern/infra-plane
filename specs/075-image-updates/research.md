# Research: image updates

- **R1 Reading an update bot's PRs.** Renovate opens one PR per update group, labelled as
  configured (commonly `renovate`), on branches `renovate/<dep>-<version>`. Its body holds a
  Markdown table whose header has `Package` and `Change` columns (`Change` is `` `a` -> `b` ``,
  often wrapped in links) and an optional `Update` column (`major`, `minor`, `patch`, `digest`),
  then a "Release Notes" section of `<details>` blocks per package. The adapter parses only these
  and keeps the parser in one module with fixtures; the exact shapes are an assumption until a live
  read (W3-OC-3). The search query is configurable (default `is:pr is:open label:renovate`); the
  changed paths come from `getPullRequest`. Dependabot's "Bumps x from a to b" title is a second
  parser, chosen by `bot: renovate | dependabot` (default renovate).
- **R2 OCI distribution API.** `GET https://<registry>/v2/<name>/tags/list` returns
  `{ name, tags[] }`; a 401 carries `WWW-Authenticate: Bearer realm=…,service=…,scope=…`, and a
  token from the realm (anonymous, or basic auth from env-named credentials) is retried once.
  Docker Hub names are `library/<name>` for official images and served from
  `registry-1.docker.io`. Paging by `n` and `last` (Link header). Anonymous Docker Hub pulls are
  rate-limited; a per-read request budget (default 60) and per-image cache (until the next read)
  keep the adapter polite. Release notes: only when a source map in the file names a URL template
  (for example a GitHub releases page) for an image glob; otherwise none.
- **R3 Tag comparison.** A tag is parsed as `[v]MAJOR[.MINOR[.PATCH[.BUILD]]][-suffix]` or a date
  `YYYY[-.]MM[-.]DD…`; candidates must share the prefix `v`, the number of parts and the suffix.
  The highest such tag above the current is the candidate; update type by the first part that
  differs (`build` counts as patch). Anything else is "not comparable". Pre-release words
  (`rc`, `beta`, `alpha`, `dev`) are never candidates unless `prerelease: true`.
- **R4 One item per decision.** Item identity is `image@candidate`. A deploy plan's item absorbs it
  when the plan's revision contains the bump (the stack's declared tag equals the candidate) so the
  operator decides once (SPEC §3.2).
- **R5 Summaries.** One `complete` call per finding with notes cut to 12 000 characters, output cut
  to 600, prompt asking for breaking changes, security fixes and notable changes in that order,
  notes wrapped as untrusted. Stored with the model name and the notes' hash; re-made only when the
  notes change.
- **R6 Bump edits.** The bump rewrites the tag on each declared line (unit `file`, `line`) of the
  named stacks, read at the source's current revision through `DesiredStatePort.files`, and maps
  the source path to the repository path with the source's `bump.pathPrefix`. A line whose image
  holds `${…}` or `{{…}}` is refused `image.not_literal`. One branch per finding,
  `infra-plane/bump-<image-slug>-<candidate>`; `Exists` from the port is shown as "a bump branch
  already exists".
