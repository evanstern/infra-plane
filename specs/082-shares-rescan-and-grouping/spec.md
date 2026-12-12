# Feature Specification: Shares re-scan, declared shares, permission reasons, grouping

**Feature Branch**: `claude/project-thread-7hqide` (task TASK-146)

**Created**: 2026-12-12

**Status**: Draft

**Input**: operator feedback from live testing, 2026-12-12: the Shares list shows only a few of
the shared folders (likely permissions); a change made to one shared folder was not picked up;
the operator wants a re-scan and a way to add a share; and Shares should be divided further as
Shares › instance › folders.

Context from the live run: the NAS read account sees only the shares it may read (spec 074: a
non-admin account falls back to File Station `list_share`, which lists readable shares only), so
shares the account cannot read never appear. It builds on spec 060 (TASK-43, ADR-0032), spec 074
(TASK-128) and configuration layering (ADR-0043).

## Operator answers

- The four asks above are Evan's; nothing in them is open. Writes to the NAS stay out of scope
  (the storage adapter is read-only by Evan's earlier pick).

## Decisions this spec makes

- **D1. Find out first why a change was not picked up.** Before building, the implementer traces
  how the share list and share facts are refreshed today (storage service poll, entity tree,
  caches, the web loader) and records the cause in `deviations.md`. The fix for that cause is
  part of this card (for example: the share list was read once at start-up, or a cache outlived
  the poll).
- **D2. Re-scan on demand.** A "Re-scan" button on the Shares page (per instance and for all)
  and a `storage_rescan` operation (effect `read`; it only reads the NAS) re-read the share list
  and each share's facts now, then refresh the page. Each instance shows "Last scanned <time>"
  and the next scheduled scan. A re-scan already running for an instance is joined, not
  duplicated. Audit records who asked for it.
- **D3. Declared shares ("add a share").** An operator can declare a share by name for an
  instance (Settings → Storage, and an "Add a share" action on the instance's Shares page). It is
  stored as a `storage-share` app record (`instance`, `name`, optional `note`), layered over an
  optional `shares:` list per instance in `IP_STORAGE_FILE` (ADR-0043). Declared and discovered
  shares merge by name.
- **D4. Permission reasons.** A declared share that the read account cannot see shows as
  "Not visible" with the reason: the read account (named by its user name, which is config, not a
  secret) lacks read access, and how to fix it ("In DSM, Control Panel → Shared Folder → <name> →
  Edit → Permissions, give <account> Read only"). The Shares page also shows, per instance, a note
  when the adapter is in File Station mode: "Only shares this account can read are listed." The
  adapter exposes its mode (`admin` or `fileStation`) so the UI can say so. Wording lives in the
  adapter's docs so other vendors' adapters can give their own fix steps.
- **D5. Grouping.** The Shares page and the estate tree group shares by NAS instance, then list
  that instance's shared folders: `Shares › <instance> › <share>`. An instance row shows its
  health, share count, hidden-declared count and last scan. Routes stay
  `/estate/shares/:instance/:share/:tab`; a new `/estate/shares/:instance` page lists one
  instance's shares. Breadcrumbs follow the same three levels.
- **D6. Operation and API.** `GET /api/storage/instances/:instance/shares` returns discovered and
  declared shares with visibility; `POST /api/storage/rescan` (body optional `instance`);
  `POST/DELETE /api/storage/instances/:instance/declared-shares`. Declared-share edits are
  operator-only for agents; `storage_rescan` is in the default tool set.
- **D7. Tests and demo.** The fake storage adapter gains a hidden share (declared in the demo
  config, not readable) and a control to change a share's facts, so e2e proves: re-scan picks up
  a change; a declared hidden share shows the reason; grouping by instance. Fixture tests cover
  File Station mode reporting.
- **D8. ADR.** None needed: this extends ADR-0032 without changing it. Record choices in
  `deviations.md`.

## User Scenarios & Testing

### User Story 1: Re-scan picks up a change (P1)

1. Given a share whose facts change on the NAS, when the operator presses Re-scan, then the
   share shows the new facts and "Last scanned" updates.

### User Story 2: Add a share the account cannot read (P1)

1. Given the operator adds share `downloads` to an instance, when the read account cannot see
   it, then it shows "Not visible" with the permission reason and fix steps.
2. When access is granted and the operator re-scans, it shows as a normal share.

### User Story 3: Shares grouped by NAS (P1)

1. With two instances, the Shares page shows each instance, then its shares; the tree and
   breadcrumbs match.

### Edge cases

- A declared share that later appears is shown once (merged by name).
- An instance that is unreachable during re-scan keeps its last list, marked stale with the error.
- Deleting a declared share that comes from the file is refused (disable only), per ADR-0043.

## Requirements

- **FR-1** Re-scan on demand per instance and for all, from the UI and as an operation.
- **FR-2** Declared shares per instance, from the file and app records, merged with discovered.
- **FR-3** Hidden declared shares show a permission reason and fix steps; File Station mode is
  stated.
- **FR-4** Shares grouped by instance, then folder, in the page, tree and breadcrumbs.
- **FR-5** The root cause of the missed change is found, fixed and recorded.

## Assumptions

- Granting the read account access on the NAS is Evan's step; infra-plane never writes to the
  NAS.
