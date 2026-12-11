# Implementation Plan: Unified change timeline

**Branch**: `claude/project-thread-ke5s57` | **Date**: 2026-12-11 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/043-unified-timeline/spec.md`

## Summary

One newest-first list of change events, read in place from the sources that exist today, served
at `GET /api/timeline`, as the MCP read tool `list_timeline`, on the page `/timeline`, and as the
Changes tab of each entity page in the shell's entity frame. No event is stored: a core
**timeline service** asks each **event source** for a page of its own events, merges them by
`(at desc, id desc)`, and hands back an opaque cursor. This build has two sources:

- **audit**: maps change entries of the audit log to `plan.*`, `change.applied`,
  `restore-proof.recorded` and `agent-key.*` events. It queries only the tools it maps, through
  a small extension of the record-store port's `where` filter (a list of values means "any of").
- **backups**: maps the backup service's cached backups to `backup.run` events.

The work is split so the core, API and MCP phases do not wait for TASK-97; the web phase does
(runbook, lane C). Design decisions are in [research.md](research.md).

## Technical Context

**Language/Version**: TypeScript on Node, as the rest of the monorepo

**Primary Dependencies**: none new. zod in `packages/contracts` (ADR-0021); Hono in `apps/api`;
the MCP SDK already in `apps/mcp`; React Router 8 and `packages/ui` in `apps/web`

**Storage**: none new. The record-store port's query gains "any of" matching in `where`
(both stores, covered by the port's contract suite)

**Testing**: vitest unit and contract suites per package; Playwright e2e against the demo stack
(CI only; implementers do not run e2e)

**Target Platform**: the existing container deployment (ADR-0014)

**Project Type**: Turborepo monorepo web service (ADR-0020)

**Performance Goals**: the first page within 2 s on the demo stack with 1,000 events (SC-003)

**Constraints**: no copied records (ADR-0011); no site data (Principle I); every read audited
(ADR-0009); secrets never in a summary (redacted args only)

**Scale/Scope**: two sources, eight kinds; page size default 50, max 200

## Constitution Check

_GATE: Must pass before Phase 0 research. Re-check after Phase 1 design._

- [x] **I. No site data:** fixtures use `vm-example-01`, `example.internal`, demo actors.
- [x] **II. Ports and adapters:** event sources live in core and read through existing ports and
      services (record store, backup service). The record-store port extension is covered by
      its contract suite for both adapters. No vendor call in core.
- [x] **III. Gate writes at the tool:** the feature is read-only. Its API route and MCP tool are
      audited as reads (`timeline.list`, `list_timeline`).
- [x] **IV. Cite or abstain:** no answer generation here. Events carry a link to the record
      that proves them, which a later display block and citations can use.
- [x] **V. Vertical slices:** core, contract, API, MCP and web in one card, with tests at each
      layer and an e2e walk.

Post-design re-check: unchanged, all pass.

## Project Structure

### Documentation (this feature)

```text
specs/043-unified-timeline/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── timeline-api.md
│   └── record-store-where-any.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
packages/contracts/src/
├── timeline.ts               # NEW: event, kind, query and page schemas
├── errors.ts                 # + timeline error codes (append at end of their group)
└── index.ts                  # export
packages/core/src/
├── ports/record-store.ts     # QueryFilter.where value may be a readonly array ("any of")
├── domain/timeline.ts        # NEW: event type, entity keys, merge and cursor encode/decode
├── app/timeline.ts           # NEW: createTimelineService(sources) + EventSource interface
├── app/timeline-audit.ts     # NEW: audit event source (tool → kind mapping)
├── app/timeline-backups.ts   # NEW: backup event source
├── app/backups.ts            # + runs(): cached backups with subject and source name
└── index.ts                  # export
packages/store-memory/src/index.ts     # "any of" in where
packages/store-postgres/src/index.ts   # "any of" in where (IN)
apps/server/src/              # wire the timeline service into services
apps/api/src/api/timeline.ts  # NEW: GET /api/timeline
apps/api/src/app.ts           # mount
apps/mcp/src/tools/timeline.ts # NEW: list_timeline
apps/web/app/
├── routes/timeline.tsx       # NEW: /timeline
├── components/timeline-list.tsx   # NEW: list, filters, paging (shared with the Changes tab)
├── lib/api.ts                # + listTimeline()
└── routes.ts                 # + timeline route and the Changes tab routes (in TASK-97's frame)
packages/ui/src/components/ds/timeline-row.tsx  # NEW: the row (additions §4.7), gallery entry
e2e/timeline.spec.ts          # NEW
```

**Structure Decision**: the existing monorepo layout. Event sources are core application code,
not ports: they adapt core services, not external systems. A later slice adds a source file and
registers it in the server composition root.

## Phases

1. **Contracts and store.** zod schemas; error codes; record-store "any of" in both stores and
   in the contract suite.
2. **Core.** Domain merge and cursor; the timeline service; the audit and backup sources; the
   backup service's `runs()`. Unit tests first.
3. **API and MCP.** `GET /api/timeline`; `list_timeline`; server wiring; tests on both.
4. **Web: `/timeline`.** The row in `packages/ui` with its gallery entry; the list with filters in
   the address, paging, unreachable-source notice, empty and error states; the route. Waits for
   TASK-97 only for the top-bar link and the page frame; see research R6.
5. **Web: Changes tab.** The entity frame's Changes tab on the VM and node pages. Waits for
   TASK-97 to merge.
6. **E2E and docs.** `e2e/timeline.spec.ts`; README feature list.

## Complexity Tracking

No constitution violations.
