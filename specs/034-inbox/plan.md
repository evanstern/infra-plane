# Implementation Plan: Inbox

**Branch**: `claude/project-thread-moenit` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)
**Task**: TASK-98 | **Runbook**: lane A

## Summary

A core inbox-kind registry and Inbox service over the built plans and backups; snooze and
dismiss as audited `inbox-disposition` records; registered operations and API routes; contract
schemas; the Check family; and the web Inbox (list, evidence view, Quiet panel, snooze and
dismiss forms), now the landing page.

## Design

### Core (`packages/core/src`)

- `domain/inbox.ts`: types `InboxGroup` (`cannot-wait` | `this-week` | `when-you-can`),
  `InboxItem` `{ id, kind, group, pill: { family, state }, title, entity: { kind, id, name,
  href }, since: Date, sinceWord, deadline?, rankReason, fingerprint, action: { label, href },
  secondary?, evidence: EvidenceRow[], report: { label, href }, note? }`, `EvidenceRow { fact,
  source, at: Date, stale: boolean }`, `Disposition`; pure `rank(items)`, `fingerprintOf(facts)`,
  `applyDispositions(items, dispositions, now)`.
- `app/inbox/kinds.ts`: `InboxKind` interface and `INBOX_KINDS` list; `app/inbox/kinds/plan-pending.ts`,
  `backup-*.ts` per spec D2.
- `app/inbox/service.ts`: `createInboxService({ store, audit, clock, kinds, services })` with
  `list()`, `item(id)`, `snooze(id, reason, until, actor)`, `dismiss(id, reason, actor)`,
  `undo(id, actor)`, `quiet()` (D9), `counts()`. Writes use `compareAndSet` on the disposition
  record and one audit entry per write.
- `ports/record-store.ts`: add `"inbox-disposition"` to `RecordType`; memory and Postgres stores
  accept it (check whether Postgres needs a migration; if so `0003_inbox_disposition.sql`).
- `app/operations/inbox.ts`: `inbox_list`, `inbox_item` (read), `inbox_snooze`, `inbox_dismiss`,
  `inbox_undo` (record), added to the registry index; `OperationServices` gains `inbox`.
- Wire the service in the composition root (`apps/server`) where other services are built.

### Contracts (`packages/contracts/src/inbox.ts`)

zod schemas for the item view, list response (`groups`, `counts`, `hidden` summary), item
response, quiet response, and the snooze/dismiss/undo requests (reason 1–500 chars; `until`
ISO time in the future, at most 90 days). New error codes only if needed, appended at the end of
their group.

### API (`apps/api/src/api/inbox.ts`)

Routes per spec D5, session-authenticated like the other operator routes, CSRF on POST, through
the operation registry's invoke path so audit is uniform.

### Design system (`packages/ui`)

Check family in `states.ts` (D8) with icon keys `Activity` and `BellOff` mapped in `icons.tsx`;
token check passes (rule 5 Inbox view set now includes Check).

### Web (`apps/web/app`)

- `routes/inbox.tsx` (layout: list + outlet; wide master-detail, narrow list only) and
  `routes/inbox.$item.tsx` (evidence view; on narrow a page with Back), `handle.view` for the
  panel ("Inbox", "Inbox · <title>").
- `components/inbox/`: `rank-heading.tsx` (heading + CountText), `inbox-item.tsx`,
  `evidence-view.tsx`, `evidence-bodies.ts` (registry keyed by kind id, empty now),
  `quiet-panel.tsx`, `disposition-form.tsx` (snooze: reason + until; dismiss: reason),
  `hidden-list.tsx` (Show: snoozed and dismissed with Undo).
- "Ask about this" calls the assistant provider's open with the opener element.
- `lib/sections.ts`: Inbox `available: true`; top bar count from `GET /api/inbox` counts (client
  side like Plans, null on failure).
- Tokens per additions §4.3; no new colours.

### Tests

- Core unit: ranking and grouping, fingerprint, dispositions (snooze expiry, dismissal lapse on
  fingerprint change, undo), each kind's collect from fixtures (D2 merges), a test kind registered
  without touching the service, quiet lines and sources.
- Operations: effect classes; one audit entry per write; refusals for bad reason/until.
- API: routes, CSRF, schemas.
- Stores: memory store round-trip; Postgres store test for the new type (runs in CI).
- Web: list grouping and counts, evidence view parts, forms validation, Show/Undo, Quiet panel,
  top bar Inbox count, `/` → `/inbox`.
- e2e `e2e/inbox.spec.ts`: land on Inbox from `/`, select an item, snooze with a reason, Show,
  Undo; narrow push page; Quiet panel visible with nothing selected. Update e2e that assumed `/`
  lands on Estate.
