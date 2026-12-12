# Knowledge capture: keep what a conversation found

After a useful conversation you can keep what it found, so it is not left only in chat. **Capture**
turns a conversation into one of three things, and an abstained answer can become a tracked
question. Every write waits for your confirmation. The design is `specs/072-knowledge-capture/` and
`docs/adr/0051-knowledge-capture-approval.md`.

| Kind               | Where it goes                      | Undo                             |
| ------------------ | ---------------------------------- | -------------------------------- |
| **Lesson**         | the knowledge store (Akashic)      | 15 minutes                       |
| **Decision**       | the knowledge store (Akashic)      | 15 minutes                       |
| **Runbook change** | a draft pull request on your forge | none here: close it on the forge |
| **Research item**  | your Inbox, kind `research.open`   | dismiss it like any item         |

## How a capture goes

1. Under the last answer of a conversation, in **Ask** and in the assistant panel, open the
   **Capture** menu. It lists only the kinds your deployment configured. With none configured the
   menu is not shown.
2. The assistant drafts the entry from the conversation. Citations stay as links to the sources and
   record URNs they came from. If the model cannot draft, you can write a lesson or a decision by
   hand.
3. You edit the draft:
   - Lesson: title, body (markdown), tags.
   - Decision: title, context, options (one per line), choice, reasons (one per line), notes, tags.
   - Runbook change: you first pick the repository (from the configured list) and the file path, then
     edit the pull request title, its description and the new content of the whole file.
4. **Review** puts one confirmation on the conversation. It shows the exact entry that will be
   written, or for a runbook change the diff between the file now and the new content (the same
   diff block the assistant uses elsewhere). Nothing is written yet.
5. **Confirm** writes it. The settled line shows who confirmed it, links the pull request or shows the
   entry's URN (`urn:infra-plane:lesson:<id>` or `urn:infra-plane:decision:<id>`), and offers **Undo**
   for a lesson or a decision.

Only the operator who asked can capture from that conversation. No agent key can: the capture
operations are operator-only. A conversation holds one open confirmation at a time; settle or cancel
it before the next capture. Capturing again after settling replaces the settled line of the earlier
one (the earlier write stays, and both are in the audit log).

## Approval and Undo

A lesson or a decision is a record infra-plane keeps in its own knowledge store, so one confirmation
with Undo is the approval (ADR-0051). Undo deletes the entry from the store and works for 15 minutes
after the write. After that, remove the entry in Akashic. Infrastructure changes keep the plan gate;
capture never touches one.

A runbook change opens a **draft** pull request. The review on the forge is the real approval, and
nothing merges from here. There is no Undo: to withdraw it, close the pull request on the forge. The
pull request description links back to the conversation and its sources.

Every capture is audited with the conversation id and the URN or pull request URL it created.

## Research items

When an answer abstains ("No answer."), the answer offers **Open a research item**. It puts a
`research.open` item in the Inbox (group "When you can") with the question, the sources searched and
why there was no answer, and a link back to the conversation. There is no confirmation: it is your
own inbox. Asking twice for the same question opens one item. Dismiss it when the gap is closed.

## Configure it

In `deploy/.env` (the full table is in `docs/deploy.md`):

| Variable             | Required                         | Meaning                                                                                                                                                                                                          |
| -------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `IP_KNOWLEDGE_STORE` | to capture lessons and decisions | `akashic` or `fake`. `akashic` reuses `IP_AKASHIC_URL` and `IP_AKASHIC_TOKEN` and refuses start-up without `IP_AKASHIC_URL`. `fake` is demo only (an in-memory store) and is refused when `NODE_ENV=production`. |
| `IP_CHANGE_REPOS`    | to capture runbook changes       | Comma-separated `owner/name` pairs a runbook change may target, for example `example/infra,example/runbooks`. Needs `IP_GITHUB_TOKEN`. A malformed or repeated entry refuses start-up.                           |
| `IP_GITHUB_TOKEN`    | with `IP_CHANGE_REPOS`           | A token that can write, see below. Secret: set `IP_GITHUB_TOKEN_FILE=/run/infra-plane/secrets/github_token`.                                                                                                     |
| `IP_GITHUB_API_URL`  | no                               | API root. Default `https://api.github.com`; GitHub Enterprise Server is `https://<your-host>/api/v3`.                                                                                                            |

A kind whose variable is unset is off, and the Capture menu hides it. Research items need neither.
The two lists are independent: set only `IP_KNOWLEDGE_STORE` to capture lessons and decisions and no
runbook changes, or only `IP_CHANGE_REPOS` for the reverse.

`IP_GITHUB_TOKEN` and `IP_GITHUB_API_URL` are shared with the history source
(`docs/history-source.md`). If you use both, one token serves both and must hold the write scopes
below; the history source only reads with it.

## The GitHub token: extra scopes

The history source needs only read. Opening a pull request needs two more. Create a **fine-grained
personal access token** (or a GitHub App installation token with the same permissions):

1. Resource owner: the user or organization that owns the repositories.
2. Repository access: **Only select repositories**, exactly the repositories in `IP_CHANGE_REPOS`.
3. Repository permissions:
   - **Contents**: **Read and write** (reads the file, creates the branch and the commit).
   - **Pull requests**: **Read and write** (opens the draft pull request).
   - **Metadata**: read (GitHub adds this one by itself).
4. No account, organization, workflow or administration permission. The token cannot merge unless
   you also grant it that; do not.
5. Set a short expiry and a reminder to rotate it.

Branch protection on the base branch still applies: the change goes on a new branch named
`infra-plane/runbook-<hash>` and is only a draft pull request.

## What the lesson looks like in Akashic

Each lesson or decision is one curated Akashic entry in category `notes`, scope `global`. Its tags:

- `infra-plane:lesson` or `infra-plane:decision`: the record type, to find all of one kind.
- the record's URN, for example `urn:infra-plane:lesson:<id>`: how infra-plane finds the entry again
  for Undo.
- your own tags from the editor. The `infra-plane:` and `urn:` prefixes are reserved and refused.

The entry body is the record as readable markdown followed by one fenced `infra-plane-record` block
holding the record as JSON. Only the block is read back, so editing the prose in Akashic does not
change the record. A later question can cite the entry like any other Akashic document.

## Check that it works

1. Restart the server. A missing `IP_AKASHIC_URL` with `IP_KNOWLEDGE_STORE=akashic`, a malformed
   `IP_CHANGE_REPOS` entry or a missing `IP_GITHUB_TOKEN` stops start-up with a message that names the
   variable.
2. Ask a question that gets an answer, then open **Capture**. The kinds you configured are listed.
3. Capture a lesson, confirm it, and find the entry in Akashic by its `infra-plane:lesson` tag. Undo it.
4. Capture a runbook change against a test repository: the pull request opens as a draft and its
   description links back to the conversation.
5. Ask something no source covers and open a research item. It shows in the Inbox.

## Guide for an AI-assisted setup

Give the assistant this page and `docs/deploy.md`, and tell it which repositories a runbook change
may touch and whether you keep lessons in Akashic. It should:

1. Set `IP_KNOWLEDGE_STORE=akashic` (with `IP_AKASHIC_URL` and `IP_AKASHIC_TOKEN_FILE` already set) in
   `deploy/.env`.
2. Set `IP_CHANGE_REPOS` to the repositories you named, and `IP_GITHUB_API_URL` for Enterprise Server.
3. Ask you to create the fine-grained token with the Contents and Pull requests write permissions
   above and to put it in the secrets directory as `github_token`. It must not ask you to paste the
   token into the chat.
4. Set `IP_GITHUB_TOKEN_FILE=/run/infra-plane/secrets/github_token`.
5. Restart and run the check above.

## Demo

`IP_FAKE_SOURCE=true` wires an in-memory knowledge store and a fake forge with the placeholder
repository `example/infra`, which holds the demo runbook `runbooks/demo-web.md`, and needs none of the
variables above. Ask "How long does a restore take?", then Capture a lesson, or a runbook change
against `example/infra` and `runbooks/demo-web.md`. Ask something the demo sources do not cover to
see the research item. The demo model drafts from the last question and answer. Not allowed when
`NODE_ENV=production`.
