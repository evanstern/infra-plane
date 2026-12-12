# Feature Specification: Agent-authored pull requests for fixes

**Feature branch:** `task-57-local` · **Card:** TASK-57 · **Spec:** 117 · **ADR:** 0073
**Status:** Draft. Builds on spec 072 (forge-change port, `forge_open_runbook_change`), spec 052
(agent runs) and spec 077 (agent keys).

## Context

Agents can read the estate and propose plans, but a fix that lives in a repository (a config file,
a doc, a pinned image or version) has no path today except a person copying it by hand. Spec 072
gave infra-plane the write side of a forge (`ForgeChangePort`), used only by an operator for
runbook files. This feature lets an agent propose config, docs and re-pin fixes as **draft pull
requests**, so the forge's normal review is the gate (product SPEC sections 10 and 14.4). A pull
request is reviewed in the forge and is not an inbox item. It shows as a row on the run page and
on the Timeline.

## Design decisions

- **D1. One operation.** `forge_open_fix_pr`, effect `record`, hints write / not destructive / not
  idempotent. Unlike `forge_open_runbook_change` it is **not** operator-only: an agent (actor kind
  `agent`, through an agent key on MCP or the gateway) and an operator (chat, with the usual
  preview and confirm) may both call it. It never merges, never marks ready for review, and always
  opens a draft (`draft: true` is fixed, not an input).
- **D2. Which repositories (operator pick, decision card 2026-12-12).** A deployment list
  `IP_AGENT_PR_REPOS` (comma-separated `owner/name`, same parsing and start-up refusals as
  `IP_CHANGE_REPOS`). It is separate from `IP_CHANGE_REPOS`: a repo open to runbook edits is not
  thereby open to agent fixes. Unset: the operation refuses with `unsupported` ("agent pull
  requests are not configured"). Each agent key may carry an optional `prRepos` list that narrows
  the deployment list for that key; an entry outside the deployment list is refused when the key
  is saved. An empty or absent `prRepos` means the whole deployment list. Operators are held to
  the deployment list only. Credentials are the existing `IP_GITHUB_TOKEN` (Contents and Pull
  requests write).
- **D3. What a change holds.** Input: `repo`, `base` (default `main`), `kind`
  (`config` | `docs` | `repin`), `title` (≤ 120), `rationale` (≤ 8,000, markdown), `files`
  (1 to 20 whole files, port limits), optional `runId` (an infra-plane agent run id, spec 052) and
  optional `contextIds` (opaque references such as `vm:101`, ≤ 20).
- **D4. Paths an agent may never touch.** Refused with `forbidden` whatever the caller:
  anything under `.github/`, `.gitlab-ci.yml`, `.gitleaksignore`, and any path whose last segment
  starts with `.env`. CI configuration and secret files are out of reach. The list is a constant
  in core with a test; it is documented, not configurable.
- **D5. Secret guard.** Before opening, each file's new content is scanned with the same
  secret-shape patterns infra-plane already uses for redaction, if one set exists in core
  (reuse it); otherwise a small exported set in core (private-key blocks, `ghp_`/`github_pat_`
  tokens, AWS access keys, `password:`/`token:` assignments with a literal value). A match
  refuses with `invalid` and names the file and line, never the matched text.
- **D6. Branch and body.** Branch `infra-plane/fix/<kind>-<shortHash>` where the hash covers repo,
  base, files and actor. Title is prefixed `[agent] ` for an agent caller. The body is the
  rationale, then a fixed trailer: who opened it (agent key name, or "operator"), the run link when
  `runId` is set, the context ids, and "Draft. Review it here; nothing merges without you."
- **D7. Daily cap.** At most `IP_AGENT_PR_DAILY_MAX` (default 10, 0 = no cap) pull requests per
  agent key per rolling 24 hours, counted from the audit log. Over the cap: refusal
  `rate-limited` with the time the next one is allowed. Operators are not capped.
- **D8. Preview.** For an operator call the preview shows one diff per file (reusing
  `fileDiffPayload`, reading each file at `base` through `readFile`), the repo and the draft
  state. An agent call is audited with the same target as the preview would show.
- **D9. Audit.** Target `{ repo, base, kind, paths, runId?, contextIds? }`; result target
  `{ repo, prNumber, prUrl, runId? }`. `settledLink` is the pull request.
- **D10. Run page rows.** The run page (`/agents/runs/:id`) gains a "Pull requests" section: one
  row per settled `forge_open_fix_pr` audit entry whose `runId` matches, newest first, showing
  title, repo, kind and a link to the forge. No row when there are none.
- **D11. Timeline rows.** Each settled `forge_open_fix_pr` entry is a Timeline item "Pull request
  opened" with actor, repo, title and the link; filterable with the existing actor filter.
  `contextIds` that name estate entities link the item to them.
- **D12. Tool sets.** The operation is in the default tool set (refused when unconfigured) and may
  be listed in an agent key's tool set. Tool-list goldens and counts move by one.
- **D13. Demo and fakes.** The demo deployment sets `IP_AGENT_PR_REPOS` to the fake forge's demo
  repo; the fake forge-change adapter records opened pull requests. No live forge in CI.
- **D14. Live runs.** Opening a pull request against a real repository from an agent needs Evan's
  go-ahead first (wave-3 runbook W3-OC-3). Docs describe setup; nothing is turned on in prod.

## Success criteria

- **SC1** With `IP_AGENT_PR_REPOS` unset the operation refuses `unsupported`; with it set, an agent
  key opens a draft pull request on the fake forge and the result holds its number and URL.
- **SC2** A repo outside the deployment list, or outside the key's `prRepos`, is refused
  `forbidden`; saving a key whose `prRepos` holds a repo outside the deployment list is refused.
- **SC3** Each D4 path is refused for an agent and for an operator.
- **SC4** A file containing a secret-shaped string is refused, the refusal names file and line,
  and does not contain the string.
- **SC5** The 11th call in 24 hours from one key is refused `rate-limited`; an operator is not.
- **SC6** The pull request is always a draft; the title carries `[agent] ` for an agent; the body
  carries the trailer with the run link when `runId` is given.
- **SC7** The run page lists the pull request for its run; the Timeline lists it with the actor.
- **SC8** e2e: an agent key calls the tool over MCP against the demo; the run page and Timeline
  show the row. Present tests, goldens (updated by one) and contract suites pass.
- **SC9** docs/deploy.md documents `IP_AGENT_PR_REPOS`, `IP_AGENT_PR_DAILY_MAX` and the token
  scopes; docs/agents (or the agent-key docs) document `prRepos` and the D4 paths.
