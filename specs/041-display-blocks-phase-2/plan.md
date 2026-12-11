# Implementation Plan: Display blocks, phase 2

**Spec**: [spec.md](spec.md) · **Task**: TASK-95 · **ADR**: 0024

## Summary

Add `chart`, `stat`, `diff` and `diagram` display kinds on the TASK-92 mechanism: contract
payloads, core projectors over stored results (and a server-side diff of two stored results),
`packages/ui` blocks registered in the display registry, chart tokens, and one-column layouts
proven at 400 px.

## Technical context

`packages/contracts/src/display.ts`; `packages/core/src/app/operations/displays.ts`,
`show.ts`, `app/displays.ts`; `packages/ui` (`display-blocks.tsx`, `block-frame.tsx`,
`diff-view.tsx` from TASK-101, `size-trend.tsx`, `components/ui` for shadcn Chart), token files
and `contrast-pairs.json`, `scripts/check-tokens.mjs`; `apps/web` Ask and the assistant panel
(TASK-99) rendering; gallery route.

## Design

- **Payloads.** `chart` (`series` ≤ 2 of `{ label, points: { t, v }[] }`, `threshold?`, `unit`,
  `lastValueText`, `table` rows for the disclosure); `stat` (≤ 4 `{ label, value, unit? }`);
  `diff` (`left`/`right` labels with handles and asOf, `lines` unified, `folded`, cap); `diagram`
  (`nodes` ≤ 60 `{ id, label, kind, state? }`, `edges` `{ from, to, label }`, `direction`).
- **Projectors.** Decision 2 of the spec. Every value comes from the stored result; the AC #2
  property test of TASK-92 is extended to the new kinds (for diff: every line's text comes from
  one of the two results).
- **Diff.** `show { kind: "diff", handle, against }`: both handles' steps must share the
  operation; the diff is a field diff of the two redacted results, flattened to dotted keys,
  rendered as unified lines (`- key: old`, `+ key: new`); unchanged keys omitted with a count.
- **UI.** `ChartBlock` on shadcn Chart (Recharts) with `--chart-1`, `--chart-2`,
  `--chart-threshold`; end labels, last value as text, data table disclosure. `StatBlock`.
  `DiffBlock` on the Diff view. `DiagramBlock` on React Flow (`@xyflow/react`) with dagre layout,
  read-only, nodes with state pills, edge labels, text list below; SSR renders the text list and
  the layout mounts on the client. `size-trend` adopts the chart tokens.
- **Width.** Each block's layout is tested at 400 px (container query or width prop) in UI
  tests and shown in the panel screens.

## Phases

1. Contracts and core projectors, diff, show extension; tests.
2. UI blocks, tokens, registry, gallery, web (Ask and panel), screens.

## Gates

`pnpm check` (token and contrast gates); MCP golden unchanged; e2e in CI.
