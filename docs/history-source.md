# The history source: why is it configured like this

infra-plane can read the commit and pull request history of the repositories that hold your
infrastructure, so an answer to "why is this configured like this?" cites the change that made it,
next to the decision record and the board task (those still come from Akashic). The source is named
`history` and shows in the Sources line of an answer. The design is `specs/070-ask-the-history/`.

The history source is read-only. It reads commits and pull requests (title, description, state,
author, time, labels and the list of changed paths). It never returns file contents and never
writes to the repository.

## What it does and does not return

- Search asks the forge for commits and pull requests that match the question, across every
  repository you list, and returns at most ten hits. Results are cached for 60 seconds per query.
- A citation of a pull request goes stale when a later push moves its head or it is updated.
- A commit message or pull request description is written by anyone with push or comment rights.
  It reaches the model only as quoted source text, cut to a fixed length. It is never an
  instruction.
- When the forge answers "rate limited" or does not answer in time, the source is reported as
  failed for that turn. The answer is written from the other sources and says so.

## Turn it on

Three variables, in `deploy/.env` (see `docs/deploy.md` for the full table):

| Variable            | Required              | Meaning                                                                                                                                                        |
| ------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `IP_HISTORY_REPOS`  | to turn the source on | Comma-separated `owner/name` pairs, for example `example/infra,example/stacks`. A malformed entry or a repeated one refuses start-up and names the variable.   |
| `IP_GITHUB_TOKEN`   | when repos are set    | A read-only token. Secret: set `IP_GITHUB_TOKEN_FILE=/run/infra-plane/secrets/github_token` and put the token in that file. Never write it in this repository. |
| `IP_GITHUB_API_URL` | no                    | API root. Default `https://api.github.com`. For GitHub Enterprise Server use `https://<your-host>/api/v3`.                                                     |

Leave `IP_HISTORY_REPOS` unset and the source is off. Setting `IP_GITHUB_TOKEN` or
`IP_GITHUB_API_URL` with neither `IP_HISTORY_REPOS` nor `IP_CHANGE_REPOS` (runbook changes, see
`docs/knowledge-capture.md`) refuses start-up, so a half-finished setup is not silent.

## The token: minimum read-only scopes

Create a **fine-grained personal access token** (or a GitHub App installation token with the same
permissions) and grant it nothing more:

1. Resource owner: the user or organization that owns the repositories.
2. Repository access: **Only select repositories**, and pick exactly the repositories in
   `IP_HISTORY_REPOS`.
3. Repository permissions, all set to **Read-only**:
   - **Contents**: read (commits and their changed paths).
   - **Pull requests**: read (pull requests, their descriptions and changed files).
   - **Metadata**: read (GitHub adds this one by itself).
4. No account permissions, no write permission of any kind, no organization permissions.
5. Set a short expiry and a reminder to rotate it. An expired token makes the source report
   `failed`; the rest of the answer still works.

A classic token needs the `repo` scope for a private repository, which is broader than this
source needs. Prefer the fine-grained token. For public repositories only, a token with no
permissions beyond Metadata is enough and only raises the rate limit.

Store the token in your secret manager and put its value in the `github_token` secret file. Do not
paste it into chat, issues or this repository.

## Check that it works

1. Restart the server. A bad repository entry or a missing token stops start-up with a message
   that names `IP_HISTORY_REPOS` or `IP_GITHUB_TOKEN`.
2. Ask a question about something that a recent pull request changed, such as "Why is
   `<service>` configured like this?". The answer's Sources line shows `history` and cites
   `pr:<owner>/<name>#<number>` or `commit:<owner>/<name>@<sha>`.
3. On an entity's **Changes** tab, the suggestion "Why is `<name>` configured like this?" asks the
   same question for that entity.

## Guide for an AI-assisted setup

Give the assistant this page and `docs/deploy.md`, and tell it which repositories to read. It should:

1. Write `IP_HISTORY_REPOS` (and `IP_GITHUB_API_URL` for Enterprise Server) in `deploy/.env`.
2. Ask you to create the fine-grained token with the permissions above, and to put it in the
   secrets directory as `github_token`. It must not ask you to paste the token into the chat.
3. Set `IP_GITHUB_TOKEN_FILE=/run/infra-plane/secrets/github_token` in `deploy/.env`.
4. Restart and run the check above.

## Demo

`IP_FAKE_SOURCE=true` adds a fake `history` source with demo commits and pull requests in the
placeholder repository `example/infra`, and needs none of the variables above. On the demo, ask "Why
is demo-web configured like this?". Not allowed when `NODE_ENV=production`.
