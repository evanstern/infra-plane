# Spec 159: Health, Storage, Drift, Hygiene and Expiry reports take the shape of the Backups report

Card: TASK-191 (after TASK-190, spec 158). Decision: `docs/decisions/task-158-declutter-reports.md` (Q3).
Mock-up: `docs/design/declutter/phase-5/round-1/index.html` (the Backups report; the other reports follow its
shape without a round of their own). Rules: `docs/design/declutter/PHASES.md`.

## The shape (from spec 158, reused, not redrawn)

Each report renders on `ReportFrame` (`apps/web/app/components/reports/report-frame.tsx`): one sentence on
top with the count that matters, the sources line folded with a down source still an alert, tabs Needs you
and All with `?tab=all`, opening on Needs you, or on All when nothing needs the operator. A row is one line
in words, links to the subject's own page, and on Needs you says what is wrong in words (pure, unit-tested
functions, most urgent first). Columns that describe one subject in detail leave the report; where the
subject's page already shows them, nothing is lost; where it does not, the row's link goes to the report's
existing per-subject view or the detail stays one click away inside the row's text (no new open-in-place rows).

## Per report

| Report  | Sentence (count that matters)                                     | Needs you holds                                             | Row (All)                                              | Leaves the report                       |
| ------- | ----------------------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------ | --------------------------------------- |
| Health  | "N of T checks are up. M need you."                               | checks not up (down, degraded, unknown for long)            | subject, its state in words, since when                | per-check detail columns                |
| Storage | "N of T stores have room. M need you."                            | stores full, filling before the fill-date window, or failed | subject + type icon, use (e.g. "38 of 64 GB"), fill date in words | the Type column becomes the icon |
| Drift   | "N of T stacks match what is declared. M need you."               | stacks drifted, missing, not running, or config failed     | stack, "matches" or what differs in words              | Declared / On host / Running / Config columns become the words |
| Hygiene | "N of T hosts are tidy. M need you."                              | hosts with security updates, a reboot needed, unknown accounts or keys, stale collection | host, what is pending in words, collected when | the eight host columns; the SSH keys table moves under All as a second list, unchanged in data |
| Expiry  | "N of T items are not due soon. M need you."                      | items inside their warning window or expired; tunnels likewise | item, expires when in words                          | per-item detail columns                 |

Where the built data names other attention states, they belong in Needs you; the words come from the data,
never invented. The Logs report and the coverage matrix on the Estate page are unchanged.

## Acceptance

- SC1. Each of the five reports opens on Needs you with a sentence on top (AC1), or on All with
  "Nothing needs you." when nothing does.
- SC2. The coverage matrix is unchanged (AC2).
- SC3. Web tests and e2e walks for the five reports updated; none skipped. `docs/help` notes for each report and
  the SPEC.md reports section amended.
- SC4. `pnpm check` green.
