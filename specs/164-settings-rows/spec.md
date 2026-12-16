# Feature Specification: Settings rows keep what identifies them and their state

**Feature branch:** `task-193-wip` · **Card:** TASK-193 · **Spec:** 164
**Status:** Ready. Builds on spec 163 (TASK-192, Settings in five tabs). Design settled by
`docs/decisions/task-158-declutter-settings.md` Q3 and the mock-up
`docs/design/declutter/phase-6/round-1/index.html` (Host access drawn open). Shared rules:
`docs/design/declutter/PHASES.md`.

## Context

Inside a Settings section, rows are wide tables: Host access has eight columns and three buttons
on every row. The operator decided (Q3) that a row keeps only what identifies the thing and its
state in words; its other fields and Remove move into Edit. Drawn for Host access; applied to each
section here. The Audit and Secrets pages stay as built (Q4).

## Design decisions

- **D1. The row.** A row is one line: the name (what identifies it), its state in words, a mark
  only when something is wrong or was just checked (the same marks as spec 163: text plus icon,
  never colour alone), then its actions. Actions on a row are at most the section's check verb
  (Test, Check, Run) and Edit. Everything else, Remove/Reset/Revoke/Disable included, is in the
  Edit dialog. Where a table is kept, it has at most three columns plus actions. Lists use the
  existing `Table` with a hidden header where a list of one-line rows reads better, or a `ul`.

- **D2. Host access (drawn).** A host row: the entity (monospace), a sentence, a mark, Test, Edit.
  The sentence and mark come from the host's status and the last test in this visit:
  - never tested this visit and status ok: "Not tested yet." no mark;
  - test `ok`: "Signs in." mark pass ("passes");
  - test failed: "Fails: <detail or error word>." mark fail;
  - status `key-not-available`: "Key not available: <name>." mark fail;
  - `host-key-unknown`: "Host key not yet trusted." mark fail; `disabled`: "Disabled." no mark.
  The per-account result is TASK-172's (carded separately); when the test result gains accounts,
  the sentence names the failing one. Edit holds the address, the four accounts with their source
  marks, Disable/Enable and Reset (Remove), as in today's form and row. **Test all** (new, next to
  Add host) tests every enabled host one after another and shows each row's result as it lands,
  with a live region announcing "Tested 3 hosts: 2 pass, 1 fails."; it is disabled while running
  and in read-only mode. Section state (spec 163) counts the failures.

- **D3. The other sections.** The cut per table (identity · state · actions on the row; the rest
  in Edit or in a "Details" disclosure inside Edit where the section has no Edit today):

  | Section         | Row keeps                                       | Moves into Edit (or Details)                                   |
  | --------------- | ----------------------------------------------- | -------------------------------------------------------------- |
  | People          | Who · role in words with scope ("Owner of all") | Scope detail, remove                                           |
  | Credentials     | Target · "3 issued, next expires in 23 days"    | Adapter, root secret source; issued table (Details)            |
  | Agent keys      | Name · "Tier X, last used 2 h ago" / "Revoked"   | Prefix, created, MCP servers, PR repos, tier change, Revoke    |
  | Agent runtimes  | Name · "Reachable" / reason                      | Kind, role, capabilities, base URL, key variable, agent key, added, remove |
  | Skipped disks   | "VM 101 scsi1" · reason                          | State, remove                                                  |
  | Wikis           | Label · "No problems" / problem count            | Name, origin, notes, version, problems list, remove            |
  | Adapter plugins | Plugin · "Reached, v1.2" / reason               | Reached at, used by                                            |
  | MCP servers     | Name · status in words, "6 of 9 tools offered"   | URL, tool policy, last check, the tools table (Details), remove |
  | Storage         | Name · "Reachable, last report 2 h ago"          | Adapter, mounts, remount, scan detail                          |
  | Models          | Provider / role · state in words                 | Address, key, tool calling, where, judge check, remove         |
  | Notifications   | Notifier / route / template name · state         | Kind, can do, matches, notifiers, repeat, format               |
  | Realm           | Section / variable · source                      | Replaces, format, value                                        |
  | Answer quality  | Set · last run in words                          | Cases, about, the run tables (Details)                         |

  A section whose rows have no Edit today gets a "Details" button that opens the same dialog
  read-only. Expiry windows (a form), Audit export, Appearance, Logs, Source of truth and Context
  engines keep their bodies: they are forms or a single fact, not lists of rows.

- **D4. What stays.** What each section configures, its API calls, validation, dialogs' fields
  and the read-only rules for the demo. The Audit and Secrets pages are unchanged (Q4).

## Success criteria

- **SC1** A host is one line with a pass or fail in words, Test and Edit; its address, accounts
  and Reset are in Edit; Test all tests every enabled host and announces the tally (web tests).
- **SC2** Each section in D3 shows its rows cut as in the table; Remove/Revoke/Reset are reached
  only through Edit (web tests per section).
- **SC3** The Audit and Secrets routes and their tests are unchanged (no diff under
  `routes/audit*`, `routes/secrets*`, `components/secrets`).
- **SC4** e2e specs that check a moved field or action open Edit (or Details) first. No test is
  skipped.
- **SC5** `docs/help` notes that describe a moved action (Remove a host, Revoke a key, …) say it is
  in Edit.
