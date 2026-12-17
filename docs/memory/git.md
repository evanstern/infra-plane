# Memory adapter: git

Notes live as markdown files in a git repository of their own, so the wiki has a history you can read,
review and revert with ordinary git. Every change is one commit.

## Layout

```
pending/<id>.md
accepted/<id>.md
expired/<id>.md
```

Each file starts with one line of JSON front matter (id, version, provenance, expiry) and then the
note's text. A commit message names the change and the operator, never the note:
`memory: accept 01H... (operator ada)`.

## Configure

```sh
IP_MEMORY=git
IP_MEMORY_GIT_DIR=/var/lib/infra-plane/memory
```

To push every change to a remote you keep:

```sh
IP_MEMORY_GIT_REMOTE=https://git.example.internal/team/memory.git
IP_MEMORY_GIT_PUSH=on
IP_MEMORY_GIT_TOKEN_ENV=MEMORY_GIT_TOKEN
MEMORY_GIT_TOKEN=<token from your secret store>
```

The remote carries no credentials, and the token is named, not written: `IP_MEMORY_GIT_TOKEN_ENV`
holds the NAME of the variable. The token is handed to git for one command at a time and never
appears in a URL, a command line, the repository's config, a commit message, a log line or the
audit log.

The directory is created and `git init` is run when it is empty. The app needs write access to it. A
missing `git` program or an unwritable directory stops the start with a message that points here.

## In a container

The published image ships the `git` program, and the app runs as the `node` user (uid 1000). The
directory must be a persistent volume that this user can write: without a volume the notes are lost
when the container is replaced, and a directory the user cannot write stops the start with "the memory
directory is not writable". The image creates `/var/lib/infra-plane/memory` owned by `node`, so a
named volume mounted there starts out writable:

```yaml
services:
  app:
    environment:
      IP_MEMORY: git
      IP_MEMORY_GIT_DIR: /var/lib/infra-plane/memory
    volumes:
      - memory:/var/lib/infra-plane/memory
volumes:
  memory:
```

A bind mount keeps the owner of the host folder: `chown 1000:1000` it first. If the folder belongs to
another user, git would refuse to run in it ("dubious ownership"); the adapter passes `safe.directory`
for this one directory on every call, so only the write permission matters. No git identity or global
git configuration is needed in the container: the adapter sets the author and committer on each commit.

## Verify

1. Restart the app with the keys above. Settings > Assistant > Memory shows "git", the directory and
   the remote without credentials.
2. On the Memory page, add a note, then accept it.
3. In the directory, `git log --stat` shows one commit for the proposal and one for the accept, and
   `accepted/<id>.md` holds the note.
4. With push on, the same commits are on the remote.

A drop deletes the file in a commit of its own; Undo within 15 minutes restores it as pending.
