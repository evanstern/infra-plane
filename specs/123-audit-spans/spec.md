# Feature spec: Audit export as OpenTelemetry GenAI spans, and an approval-manipulation guard

**Task:** TASK-86 · **Spec:** 123 · **ADR:** 0111 · **Wave:** 5, lane A · **Created:** 2026-12-13
**Status:** built on the recommended answers to two decision cards (2026-12-13, W5-OC-1):
- Q1: an OTLP push, off until configured, plus a file download.
- Q2: traces for assistant turns and for plan lifecycles, with no prompt or answer text by default.

ADR-0111 stays Proposed until Evan answers.

## Why

Card outcome: the audit log can be exported as OpenTelemetry GenAI spans (I3). Every approval
screen shows the raw diff and command, not only an agent's summary (I7). TASK-116 (ADR-0080) already
shows labelled raw parameters in the chat plan block, and the plan page shows the raw change. This
spec checks every approval surface and closes the gaps that remain.

## What changes

### D1. ADR-0111: spans are a projection of the audit log

- The hash-chained audit table (ADR-0009, spec 101) stays the record of truth. Spans are derived
  from audit rows on demand and are never written as a second log.
- **Trace ids are deterministic.** Each id is a hash of the grouping key, so an export can be
  repeated and checked:
  - an assistant turn is `conversationId` plus `turnId`;
  - a plan lifecycle is `planId`;
  - any other row is a single-span trace keyed by its `seq`.
- **Span ids are deterministic too**, taken from the row's hash. Every span carries
  `infra_plane.audit.seq` and `infra_plane.audit.hash`, so a reader can check it against the
  chain.
- **Naming follows the OpenTelemetry GenAI semantic conventions**, pinned to one version that is
  named in the ADR and in `docs/audit-export.md`. The conventions are still in development status:
  - a turn's root span is `invoke_agent infra-plane`, with `gen_ai.operation.name=invoke_agent`,
    `gen_ai.conversation.id`, and `gen_ai.request.model` when the turn records it;
  - each tool call is a child `execute_tool <tool>`, with `gen_ai.tool.name`, `gen_ai.tool.call.id`
    when known, and the outcome as the span status;
  - a plan lifecycle's spans are propose, approve and apply rows under a root `plan <action>`;
  - attributes outside GenAI use the `infra_plane.*` namespace: actor key, surface, kind, target,
    vmid, planId, outcome, reason.
- **No content by default.** Tool arguments, prompts and answers are left out. With
  `IP_AUDIT_EXPORT_CONTENT=args`, tool arguments are added as attributes: the audit's own `args`,
  which are already in the table. No prompt or answer text is ever exported, because the audit
  table does not hold it.

### D2. Export port and adapters

- A core port `AuditSpanExporterPort` takes a batch of spans, a deadline, and returns an outcome.
- Adapters:
  - `otlp-http`, which sends OTLP/HTTP JSON to `<endpoint>/v1/traces`. Its headers come by secret
    reference, for example an auth token from an env var name. Retries with backoff;
  - `fake`, for tests and the demo.
- **Push.** It is off until configured: `IP_AUDIT_EXPORT_FILE` (a realm section) or app records
  laid over the file, as host access does it. A background job exports rows past a stored cursor,
  at least once, in `seq` order. A trace is sent when its last row is older than a settle window
  (default 2 minutes), so a turn goes as one trace. The cursor and the last error show in
  Settings > Audit export. The job uses the injected clock.
- **Download.** `GET /api/audit/export?from=&to=` (or `fromSeq`/`toSeq`) returns OTLP JSON for that
  range. It is capped, at most 10,000 rows or a stated limit, and the cap is shown. The Audit page
  gets an "Export spans" action for the current filter range. Cedar: same rights as reading the
  audit log.
- An operation `audit_export_status` (read) gives the cursor, the last push, and errors.
  `audit_export_set` (record, operator-only, with preview and inverse) changes the push settings in
  the app.

### D3. Approval-manipulation guard (I7)

- **Check every approval surface:**
  - the plan page;
  - the chat plan block;
  - the inbox item that links to a plan;
  - any approve button an agent run produces.

  Each must show the raw change, the diff or command or labelled parameters, read from the stored
  plan, next to any summary.
- **Mark agent-written text.** Any summary or rationale written by an agent or the model is shown
  as agent-written ("Summary by the assistant"). It is never the only description of the change.
- **Bind approval to what was shown.** An approve request carries the plan's version or digest as
  rendered. If the stored plan has changed since, it is refused with `plan.changed`, which already
  exists if a version check is in place. Add the check wherever a surface lacks it.
- Fix the gaps the check finds, and record what each surface showed before and after in the spec's
  notes.

### D4. Docs and help

- `docs/audit-export.md`, the adapter page:
  - the pinned semconv version;
  - the span map, with an example of a turn's trace;
  - OTLP collector examples: OTel Collector, Tempo, Jaeger. Placeholders only;
  - how to verify: download a range, then check `infra_plane.audit.hash` against the Audit page.
- `docs/deploy.md` rows, and a realm section with schema regeneration plus a row in the
  `docs/adopting.md` table.
- Help wiki: the audit page note gains "Export spans", and the plans concept note gains a section
  on what approval shows.

## Acceptance (revised from the placeholder card)

1. The audit log can be exported as OpenTelemetry GenAI spans, as a download for a range and as a
   push to a configured OTLP endpoint.
2. Spans are derived from the hash-chained audit rows, and each span names its row's seq and hash.
3. No prompt or answer text is exported. Tool arguments go out only when content export is turned
   on.
4. Every approval surface shows the raw change from the stored plan beside any agent-written
   summary. An approval is refused when the plan changed after it was shown.

## Notes (T006)

Each approval surface was read for where its raw change comes from. Approve is only ever called
from the plan page (`plans.$id.tsx`) and the chat plan block (`qa-conversation.tsx`); every other
surface links to the plan page.

| Surface | Before | After |
|---|---|---|
| Plan page | Raw change section, open, from the stored plan (`GET /api/plans/:id`); free-text parameters supplied by a proposer were unmarked. | The section says it is read from the stored plan at its version, and notes when an agent supplied the parameter values. |
| Chat plan block | Target, expected result, steps and a collapsed raw change, all built from the stored plan; "Approving sends version N, the one shown". Nothing said the assistant's prose is not the plan. | The raw change names its source: the stored plan, not the assistant's words. |
| Inbox `plan.pending` item | Title, target, expected result and expiry only; no raw change. It never approves, it links to the plan page. | Adds an evidence row with the raw change line, from the stored plan. |
| Agent run page | Agent-written result and messages unlabelled; links to the plan only. | The result is labelled "Written by the agent" and points to the plan for the raw change. |

Staleness: the approve call requires `planVersion`. A plan's content never changes after it is
created, only its status, which bumps the version, so the version acts as the digest of what was
shown. A stale or old version is refused with the existing `stale-version` (409), also on a
compare-and-set conflict. No new `plan.changed` code was added. Tests:
`apps/server/test/approval-guard.test.ts`.

