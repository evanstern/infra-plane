# Memory adapter: fake

Keeps notes in the server's memory, for tests and the demo. Nothing is written to disk: notes are gone
when the server stops. The server refuses it when `NODE_ENV=production`. It is what `pnpm eval:demo`
uses for the memory task cases, together with the fake guard.

## Configure

```sh
IP_MEMORY=fake
```

With the fake guard on as well, you can see how a flagged or blocked note behaves:

```sh
IP_GUARD=fake
```

## Verify

1. Restart with `IP_MEMORY=fake`. Settings > Assistant > Memory shows "fake" and no directory.
2. On the Memory page, add a note. It is filed as pending; accept it, and it moves to Accepted.
3. A note whose text holds `[[guard:flag]]` shows "Needs your review" and offers Accept only after
   you open it. A note holding `[[guard:block]]` offers Drop only.
4. Run `pnpm eval:demo`. The four memory cases report pass^k 1.
