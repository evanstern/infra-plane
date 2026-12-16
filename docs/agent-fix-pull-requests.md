# Agent-authored pull requests for fixes

An agent can propose a config, docs or re-pin fix as a **draft pull request**. The forge's review is
the gate: infra-plane never merges, never marks a pull request ready, and a pull request is reviewed
on the forge, not in the Inbox. Spec 117, ADR-0073.

## Set it up

1. Create a token with **Contents** and **Pull requests** write on the repositories below and give it
   to infra-plane as `IP_GITHUB_TOKEN` (or `IP_GITHUB_TOKEN_FILE`). It is the same token the history
   and runbook-change lists use; infra-plane never logs or shows it.
2. Set `IP_AGENT_PR_REPOS` to the repositories an agent may target, for example
   `example/infra,example/docs`. It is separate from `IP_CHANGE_REPOS`: a repository open to runbook
   edits is not thereby open to agent fixes. Unset, the tool refuses with `unsupported` ("agent pull
   requests are not configured"). Entries are `owner/name`; a malformed or repeated one refuses
   start-up.
3. Optionally set `IP_AGENT_PR_DAILY_MAX` (default `10`, `0` is no cap).
4. To narrow one key, fill **Pull request repositories** in the Agent keys section of Settings, or send
   `{"name": "...", "prRepos": ["example/infra"]}` to `POST /api/agent-keys`. Each entry must be in
   `IP_AGENT_PR_REPOS`; a key with an entry outside the list is refused when saved. No `prRepos` means
   the whole deployment list. Operators are held to the deployment list only.

`forge_open_fix_pr` is in the default agent tool set. Opening a pull request against a real
repository from an agent needs the operator's go-ahead first (wave-3 runbook W3-OC-3); nothing is
turned on by this feature. The demo (`IP_FAKE_SOURCE=true`) uses the fake forge and its demo
repository, and opens nothing outside the process.

## What a call holds

| Field        | Rule                                                                      |
| ------------ | ------------------------------------------------------------------------- |
| `repo`       | `owner/name`, from the list                                               |
| `base`       | branch to change, default `main`                                          |
| `kind`       | `config`, `docs` or `repin`                                               |
| `title`      | up to 120 characters; an agent's pull request is titled `[agent] <title>` |
| `rationale`  | markdown, up to 8,000 characters                                          |
| `files`      | 1 to 20 whole files (`path` and full new `content`)                       |
| `runId`      | optional: the infra-plane agent run it came from                          |
| `contextIds` | optional: up to 20 opaque references such as `vm:101`                     |

The pull request is always a draft, on the branch `infra-plane/fix/<kind>-<hash>`. Its body is the
rationale followed by who opened it (the agent key's name, or "operator"), the run when `runId` is
set, the context ids, and "Draft. Review it here; nothing merges without you."

## What it refuses

- **Forbidden paths**, for an agent and for an operator: anything under a `.github/` directory, a file
  named `.gitlab-ci.yml` or `.gitleaksignore`, and any file whose name starts with `.env`. CI
  configuration and secret files are out of reach. The list is a constant in core, not configurable.
- **Secrets.** Each file's new content is scanned for private-key blocks, GitHub, AWS, Proxmox and
  infra-plane agent-key tokens, bearer credentials and `password:` or `token:` style assignments with
  a literal value. A match is refused as `invalid`, naming the file, the line and the kind of match,
  never the matched text. Use a reference (`${VARIABLE}`) instead.
- **A repository** outside `IP_AGENT_PR_REPOS`, or outside the key's `prRepos`: `forbidden`.
- **The daily cap**: the call after `IP_AGENT_PR_DAILY_MAX` in 24 hours from one key is refused
  `rate-limited`, with the time the next one is allowed. The count comes from the audit log.

## Where it shows

- The audit log records the intent and the settled call, with the repository, paths, `runId` and the
  pull request number and URL.
- The run page (`/agents/runs/:id`) has a **Pull requests** section for a run that opened some.
- The Timeline has a "Pull request opened" item (`fix-pr.opened`) with the actor, repository, title
  and a link to the forge; `contextIds` that name estate entities tie it to them.

To withdraw a pull request, close it on the forge.
