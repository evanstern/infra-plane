# Deviations and judgment calls (spec 082)

None reopens D1-D8.

## D1: why a change on the NAS was not picked up

Traced from the code, not reproduced: the real NAS is out of reach of this lane (no writes, no
real host in the repository), so the cause below is the one the code proves, and the live check
is the operator's first re-scan after the fix.

The path today: `startStorageService` polls every 60 s (`packages/core/src/app/storage/service.ts`
`refreshNow`, `schedule`, previously one `pollInstance` per instance) and keeps the last good read
of each instance. The web loader reads the service's memory (`GET /api/storage/shares`,
`apps/web/app/lib/shell-data.ts` reloads the tree on every page change), with no HTTP cache on
the way. The forecast cache is cleared at the end of every poll. None of these holds a share list
for longer than one poll. Two causes remain, both in the Synology adapter and the poll:

1. **A DSM session was kept for the life of the process.** `packages/storage-synology/src/index.ts`
   (`data()`, previously `const id = sid ?? (await login(deadline))`) signed in once and reused the
   session until DSM answered 119 or 106. A DSM session keeps the rights the account had when it
   signed in, so a read permission granted on the NAS afterwards (the "evan" folder was changed
   after the first read) was never seen: File Station listed only what the account could read at
   sign-in. The adapter's mode was equally sticky: after the first DSM 105 it read File Station
   for good ("until it signs in again", and it never signed in again).
2. **Nothing could ask for a fresh read.** In File Station mode the adapter reports no use or
   quota per share (`readFileStation` returns `usedBytes: null`, `quotaBytes: null`), the poll
   gave the operator no way to see when it last ran, and there was no re-scan.

Fix: the adapter signs in again after `sessionMaxAgeMs` (default five minutes) and on
`refresh()`, which also resets the mode to `admin` so an account promoted since is noticed
(`dropSession`, `refresh`, session-age check in `data()`); the service calls `refresh()` before a
re-scan (`scanInstance(s, true)`) and shows last and next scan times, so a stale list is visible.
Tests: `packages/storage-synology/test/adapter.test.ts` (a permission granted after the first
read is seen after a re-scan and after the session ages) and `packages/core/test/storage-service.test.ts`.

## Judgment calls

- There was no "Shares page" in the app (the tree's Shares group linked to the Storage report), so
  `/estate/shares` is new; the tree's Shares row and the instance rows link to it.
- Declared-share edits are API and UI only. D6 says "operator-only for agents", so there is no
  write operation at all (nothing in `OPERATOR_ONLY_OPERATIONS`); the only new operation is the
  read `storage_rescan`. The default tool set grows by one.
- `DELETE /api/storage/instances/:instance/declared-shares/:name` carries the name in the path,
  and answers 200 `{instance, name, removed: true}` (the web client parses JSON bodies).
- A file entry is disabled by an app record with `disabled: true`; a remove is a tombstone
  (the store has no delete), as for `host-access`.
- One new error code, `storage.share_from_file` (409). An invalid name is `bad-input` (400).
- A declared share missing from an `admin`-mode list is `not-found` (the account sees every
  folder, so it is not a permission); in File Station mode, or when the mode is not known, it is
  `no-read-access` with the adapter's fix steps. Before the first read it is `not-scanned`.
- The fake storage's demo `nas-b` runs in `fileStation` mode with a hidden `downloads` share that
  the demo declares; the report still counts five shares because a hidden share is not a subject.
- The unreachable-instance edge case uses the existing keep-last-good behaviour; the entry list
  carries `stale: true` and the page says so.
- The card was TASK-145 when this spec was written; main later gave TASK-145 to the backup skip-list card (spec 081), so the card became TASK-146, and a second clash with the clock time-bomb card on main (PR 99) moved it to TASK-147. Commits made before the renumbering are prefixed TASK-145 or TASK-146.
- Found by the full e2e run: nothing failed in the 208 tests; the unit run showed `alerts-routing` (a 5 s/30 s backoff test) failing once while the e2e stack and the check ran together, and passing alone.
