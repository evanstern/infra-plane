# Memory

Memory is a small wiki of short notes that the assistant may read back in later conversations. It is
off until your deployment turns it on. This page says how it works and why every note is confirmed
by a person. The decision is [ADR-0134](../adr/0134-memory-wiki.md).

## How it works

1. The assistant, an agent, the weekly retrospective ([memory miner](../retrospective/memory.md)) or you propose a note: a title, a few lines, optional tags. The note is
   filed as **pending**. Nothing is remembered yet.
2. The note shows up in the Inbox ("Memory note") and on the Memory page. You read the exact note and
   **accept** or **drop** it. Accept asks once, showing the note, and offers Undo for 15 minutes.
3. Only **accepted** notes are read back, as a source the assistant can cite like any document. An
   accepted note **expires** after 180 days unless `IP_MEMORY_TTL_DAYS` says otherwise. A week or two
   before, an Inbox item offers Renew.
4. A dropped note is deleted. A pending note is never read back, never quoted and never cited.

## Why every note is confirmed

A note outlives the conversation that produced it. Text from a tool result, a document or a web page
could steer the assistant into saving an instruction for itself, and the next conversation would
trust it. So nothing is remembered on the assistant's say-so:

- A note proposed in a **tainted** turn, or flagged by the guard, is marked "Needs your review". You
  open the full note and its provenance before Accept is offered.
- A note the guard **blocked** is still filed, so you can see it, but it can only be dropped.
- Accepting is your own act, through the app. The assistant has no tool that accepts, drops or
  renews, and the audit log holds note ids and versions only, never the text of a note.

## Turn it on

Nothing is on by assumption. With `IP_MEMORY` unset the assistant is not offered the proposal tool,
the Memory page says memory is off and no source is searched.

| Key                       | Meaning                                                                      |
| ------------------------- | ---------------------------------------------------------------------------- |
| `IP_MEMORY`               | `git` or `fake`. Unset: memory is off.                                       |
| `IP_MEMORY_TTL_DAYS`      | Days an accepted note lives (1 to 3650). Default 180.                        |
| `IP_MEMORY_GIT_DIR`       | Git adapter: the directory of the notes repository.                          |
| `IP_MEMORY_GIT_BIN`       | Git adapter: the `git` program. Default `git`.                               |
| `IP_MEMORY_GIT_REMOTE`    | Git adapter: a remote to push to, without credentials.                       |
| `IP_MEMORY_GIT_PUSH`      | Git adapter: `on` to push after each change. Default `off`.                  |
| `IP_MEMORY_GIT_TOKEN_ENV` | Git adapter: the NAME of the environment variable that holds the push token. |

A wrong value stops the start with a message that names the key and the adapter's page:
[git](git.md) or [fake](fake.md).

## Where to look

- The Memory page lists Pending, Accepted and Expired notes, with who proposed each, the conversation
  and the audit rows it cites, and Accept, Drop and Renew.
- Settings > Assistant > Memory shows the adapter, where it lives, the last change and the counts.
- Agents and schedules do not search memory unless they name the `memory` source; you, in the
  assistant, do.
