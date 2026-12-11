# Implementation Plan: Display blocks, phase 1

**Spec**: [spec.md](spec.md) · **Task**: TASK-92 · **ADR**: 0024 (on 0010, 0018, 0019, 0021, 0022, 0023)

## Summary

Keep each tool step's redacted structured result on the answer record; add a data-free `show`
operation to the chat set; build display payloads on the server from stored results with
per-operation projectors; stream them as `data-display` parts; render them in Ask through a
display registry in `packages/ui` with text fallbacks.

## Technical context

`packages/core` (`app/qa-tools.ts`, `app/qa.ts`, `app/operations/*`, `domain/redact.ts`),
`packages/contracts` (`qa.ts`), `apps/api` (`qa-stream.ts`), `packages/ui` (`components/ds`,
`tool-steps.tsx`, `log-stream`, `status-badge`, `citation-chip`), `apps/web` (Ask answer
rendering, gallery route), `apps/mcp` via core `ask_question` output.

## Design

- **Contracts.** `tablePayload` (columns `{ key, label, type: text|number|state|time }`, rows
  ≤ 200), `entityPayload` (kind, name, placement, pills, facts ≤ 8), `logPayload` (lines
  `{ at, text }` ≤ 500), `stepsPayload` (the steps of the turn); `displayPartSchema` with kind,
  handle, caption, payload (union by kind, plus `unknown` passthrough for forward compatibility),
  cap, fallbackText, asOf, openFullSize.
- **Core.** `Operation.display?: { defaultKind, kinds, project(result, options) →
  { payload, cap, fallbackText }, openFullSize?(input, options) → href | null }` on the nine
  chat operations; `showOperation` (strict input schema, effect `read`, no port, `run` validates
  the handle against the turn's steps and returns `{ requested: true }`); the tool phase records
  show requests; after the tool phase the core projects each request from the stored result and
  emits `display` events; `AnswerRecord.displays` (payloads, not raw results) and
  `toolCalls[].result` (server-only; stripped from every view).
- **Columns and filter.** Projectors accept `columns` only from the result's own keys and
  `filter` only as `{ key: value }` equality over row fields; anything else → invalid input.
- **API.** `display` → `data-display` part; answer view carries `displays`.
- **UI.** `BlockFrame` (kind label, caption, body, cap line, reading slot, citation chip, "Open
  full size"), `TableBlock` (shadcn Table), `EntityBlock` (`StatusBadge`), `LogBlock`
  (`LogStream`), `StepsBlock` (tool rows with "Raw result"), `displayRegistry` and
  `DisplayBlock` that falls back to text. Gallery entries for each.
- **Web.** Ask answer renders displays after the answer text, live and on reload.
- **Raw result in steps.** The answer view gets a redacted, size-capped (16 KB) raw result per
  step for the "Raw result" disclosure; the same redaction as the chunk.

## Phases

1. Contracts and core (stored results, `show`, projectors, events, record) with tests.
2. API, UI components and registry, web rendering, screenshots.

## Gates

`pnpm check` (tokens and contrast via `scripts/check-tokens.mjs`); MCP golden unchanged; e2e in
CI; screens compared with `docs/design/product/confirmed/`.
