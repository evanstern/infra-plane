# H. Incidents, Timeline, Audit and Secrets

Working a failure end to end, and looking back at what happened.

## UC-H01 Work an incident

Actors: Owner
Before: An incident declared (UC-B06).
Scenes:

- **S1 Read the brief (main).** `/incidents/<id>`: title, state, severity, a sentence, and three facts
  (Touches, Since, Now), with the state's buttons. Tabs: What happened (opened), Evidence, Plans,
  Postmortem.
- **S2 Acknowledge.** "Acknowledge", "Note (optional)", "Acknowledge incident"; the state changes and
  the event joins What happened.
- **S3 Add a note.** "Add a note", "Add note"; it joins the list in time order.
- **S4 Change members.** Evidence > "Change what belongs to this incident"; remove one in the dialog.
- **S5 Link a plan.** Plans > "Link an existing plan"; it lists with its state. A pending linked plan
  shows under the brief as a plan block.
- **S6 Only operators.** A viewer sees the incident and no buttons.

Grounding: `docs/help/incident-page.md`, `docs/incidents.md`; e2e `incidents.spec.ts`.

## UC-H02 Resolve an incident and keep the postmortem

Actors: Owner; Knowledge sources
Scenes:

- **S1 Resolve and file (main).** "Resolve", fill "Resolution", "Resolve incident"; a postmortem
  draft is written from events, evidence and notes; Owner edits, "Save draft", "File postmortem";
  it is stored as knowledge and the assistant can cite it.
- **S2 Unfile.** "Unfile" removes it from the store; the draft stays.
- **S3 Reopen.** The failure returns; "Reopen".

Grounding: `docs/help/resolve-an-incident.md`; e2e `incidents.spec.ts`.

## UC-H03 Look back on the Timeline

Actors: Owner
Scenes:

- **S1 Read (main).** `/timeline` lists what changed, failed and was done, newest first; a plan is one
  row at its latest event saying where it ended; opening it shows its events; "Open the plan".
- **S2 Filter.** Time window, Entity (`vm:9001`), Actor, Kind; "Apply"; "Clear".
- **S3 Empty window.** "No changes in this window"; "Show all time".
- **S4 Load older.** "Load older" at the end.
- **S5 Entity Changes tab.** The same, filtered to one entity.
- **S6 Incidents in the timeline.** An incident row opens its page.

Grounding: `docs/help/timeline.md`; e2e `timeline.spec.ts`.

## UC-H04 Read and export the audit log

Actors: Owner; Audit collector
Scenes:

- **S1 Audit page (main).** `/audit` lists every tool call, change and decision with actor, surface,
  target, outcome; filters; "Apply".
- **S2 Chain verifies.** The page shows the hash chain verifies.
- **S3 Tampered (failure).** After `pnpm demo:tamper`, the page shows where the chain breaks.
- **S4 Export spans.** "Export spans" downloads OpenTelemetry spans, at most 10,000 rows, newest kept;
  the page says if the range was cut.
- **S5 Push to a collector.** See UC-J14.

Grounding: `docs/help/export-audit-spans.md`, `docs/audit-export.md`; e2e `audit-export.spec.ts`,
`audit-kind.spec.ts`.

## UC-H05 Know which secrets exist and how old they are

Actors: Owner; Secret manager
Scenes:

- **S1 Secrets page (main).** `/secrets`: Secret, State, Used by, Manager entry, Rule. No value
  anywhere.
- **S2 Overdue.** The overdue secret shows its state and an Inbox item under "When you can".
- **S3 Runbook link.** A secret with a runbook shows "Runbook".
- **S4 No source.** The page says no secret source is set up.

Grounding: `docs/help/secrets.md`, `docs/secrets.md`; e2e `secrets.spec.ts`.
