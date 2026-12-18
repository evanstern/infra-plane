# Gaps

Where the app, or the demo stack, does not do what a use case says. Found while writing the script
by reading the code (2026-12-18); none has been confirmed on a running app yet. Each gap is marked
beside its step in the script, and listed with its evidence (file and line) in the lane files below.

There are two kinds:

- **App differs.** The app does something else, or lacks the feature, or uses another label. The
  walk-through decides: fix the app, change the use case, or drop the scene.
- **Demo limit.** The app may be right, but the demo stack cannot show the scene (no control port,
  feature off in the demo compose, a scripted model with no rule for the prompt). The decision is
  whether the demo, and later the e2e fixtures, should gain the missing control.

| Lane file                        | Areas      | Gaps   |
| -------------------------------- | ---------- | ------ |
| [gaps/lane-1.md](gaps/lane-1.md) | A, B, H    | 21     |
| [gaps/lane-2.md](gaps/lane-2.md) | C, I, L, M | 16     |
| [gaps/lane-3.md](gaps/lane-3.md) | D, E       | 23     |
| [gaps/lane-4.md](gaps/lane-4.md) | F, G       | 14     |
| [gaps/lane-5.md](gaps/lane-5.md) | J, K       | 18     |
| **Total**                        |            | **92** |

## App differs: the ones most worth a look

| Gap       | Test           | In short                                                                                                                         |
| --------- | -------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| GAP-L1-2  | A01-S2         | Sign in has no return address: a deep link lands on the Inbox, not the page asked for.                                           |
| GAP-L3-2  | D01-S4         | When the target changed after approval, the plan becomes "invalid"; the approval does not stand as the help note says.           |
| GAP-L3-4  | D02-S1         | The loss checkbox and the approve button read differently from the help note ("I understand ... loses ...", "Approve rollback"). |
| GAP-L3-7  | D05-S2         | A bad snapshot name is refused only by the browser's own check, with no message from the app.                                    |
| GAP-L3-15 | D14-S1         | The plan's History does not show the short-lived credential being minted and revoked.                                            |
| GAP-L3-18 | E02-S2         | The Backups report has no "last backup failed" reason; "verification failed" reads "The store's check failed".                   |
| GAP-L2-1  | C01-S1         | The Estate page links every report except Hygiene.                                                                               |
| GAP-L2-5  | C03-S6         | A VM's Docs tab lists runbooks, not the documents that describe the VM.                                                          |
| GAP-L2-6  | C04-S2         | The Console button may show for a viewer (code reading; check on a run).                                                         |
| GAP-L2-7  | C07-S4         | A status note over 280 characters is cut short silently, not refused.                                                            |
| GAP-L4-2  | F01-S4         | An unanswerable question shows "No answer." and a reason, not the use case's wording.                                            |
| GAP-L4-6  | F03-S4         | No assistant profile offers setting a status note, so no "asks first" tool can be shown.                                         |
| GAP-L4-7  | F03-S5         | "Take me to ..." opens the page at once with Undo, rather than offering and waiting for yes.                                     |
| GAP-L4-10 | F08-S5         | The Audit page does not show a row's guard verdicts.                                                                             |
| GAP-L4-11 | G03-S5         | With no agent runtime, "Check this VM" is disabled rather than failing with a reason.                                            |
| GAP-L5-3  | J08-S2         | A second agent runtime with another name is accepted; the docs say one at a time.                                                |
| GAP-L5-13 | K01-S3, K02-S2 | A tool a key may not use is "not found" and leaves no audit row; there is no approve tool to refuse.                             |
| GAP-L5-14 | K03-S1         | Gateway endpoints list plain tool names, not `<server>__<tool>`.                                                                 |
| GAP-L5-15 | K04-S1         | A plain Cedar forbid hides the tool, so its `@reason` never shows.                                                               |

## Demo limits: what the demo would need

Most demo limits fall into a few missing controls. Adding them would let the script, and the e2e
suite after it, cover the scene on the demo:

- a control port for the fake health source (take a check down, make it flap);
- controls for the fake notifier, proxy, DNS server and credential broker to fail;
- a drill fixture whose tear-down fails;
- the guard, sandbox, retrospective miners and delegation switched on in a demo override file;
- scripted model rules for a snapshot, a rollback, a live memory question and page context;
- seed data long enough to show "Show older backups" and "Show all N lines", and a backup task that
  reports a percentage.
