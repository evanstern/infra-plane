# Contract: backup surfaces — API, MCP tools, web (spec 030)

Wire schemas live in `packages/contracts/src/backups.ts`. Errors use the existing registry and
envelope (ADR-0021). Every call below writes one audit entry.

## HTTP API (`apps/api/src/api/backups.ts`, mounted at `/api/backups`)

Session and CSRF rules are the same as every other `/api` route.

| Method and path | Body or result | Audit tool name |
|---|---|---|
| `GET /api/backups` | `backupStateSchema`: sources, subjects ordered by flags, read time | `backups.list` |
| `GET /api/backups/events` | SSE: `snapshot`, then `change` events with the full state; heartbeat every 15 s | `backups.watch` |
| `GET /api/backups/subjects/:key` | `subjectDetailSchema`: subject, recent backups, all proofs | `backups.subject` |
| `POST /api/backups/subjects/:key/proofs` | body `recordProofRequestSchema`; result `restoreProofSchema` | `backups.record_proof` |

- `:key` is a URL-encoded `SubjectKey`.
- `POST …/proofs` refuses non-operators with `not-operator` (403), audited.
- It refuses an unknown backup with `bad-input`, and a source that cannot be read with
  `unreachable`. No new error code is needed.
- "Back up now" uses the existing `POST /api/plans` with `{ action: "vm.backup", vmid, params }`.

## MCP tools (`apps/mcp/src/tools/backups.ts`)

| Tool | Input | Output | Annotations |
|---|---|---|---|
| `list_backups` | `{ flaggedOnly?: boolean }` | the same state as `GET /api/backups` | read-only |
| `get_backup_subject` | `{ key: SubjectKey }` | the same detail as the API | read-only |

- `plan_change` accepts `action: "vm.backup"`. Its description text names the new action.
- No tool records a restore proof (FR-018).

## Web (`apps/web`)

- **Nav:** a "Backups" link after "Inventory" in `shell.tsx`.
- **`routes/backups.tsx`:** the subject table, with flagged subjects first. Columns: subject and
  kind, last backup (age and outcome), verification, size with a small trend, overdue state,
  proof age. The source status line names any unreachable source with its last read time. Live
  updates come over SSE, as on the inventory page.
- **`routes/backups.$key.tsx`:** the subject detail. It lists recent backups, then proofs, then
  a "Record restore proof" form for operators. For a VM it has a "Back up now" button that
  creates the plan and opens the plan page.
- **VM detail page:** "Back up now" joins the action buttons in `vm-actions.tsx` when the
  hypervisor reports `backups.create`.
- **Plan card:** a label for `vm.backup` in `packages/ui`'s plan card.
- New presentational components go in `packages/ui` (backup row, flag badges, size trend,
  proof form). They use design-system tokens only (the check-tokens gate).

## Q&A source (`packages/source-backups`)

- Name `backups`; `kind: live`; `versionBasis: live`.
- Ids: `backups`, `backup/vm/<vmid>`, `backup/service/<name>`. Locators are `live:<id>`. The
  URL is `<public URL>/backups/<key>`.
- Content is a plain-text sheet: the subject, its flags, the newest backups with verification,
  and the newest proof.
- It passes the context-source contract suite.
