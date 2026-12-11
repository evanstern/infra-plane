# Feature Specification: Display blocks, phase 2 (chart, diff, diagram, stat)

**Feature Branch**: `claude/project-thread-k8jklu` (TASK-95, wave 1 product build sweep, lane B)

**Created**: 2026-12-11

**Status**: Draft

**Input**: Backlog TASK-95. "Metrics, diffs and graphs render in chat. Four more display kinds;
chart tokens from the design system; structured graphs with automatic layout for diagrams;
one-column layouts for the pop-out." Architecture: ADR-0024 (operator answer 4: diagrams are
structured graphs). Product: SPEC.md §11.11; design system: additions proposal §3.1 (chart
tokens), §4.4 (Diff view, built by TASK-101), §4.12.

## Context

TASK-92 built display blocks by reference: the model asks with a strict, data-free `show`; the
server projects the payload from the step's stored redacted result; unknown kinds render a text
fallback. TASK-93 added the `plan` block. The panel (TASK-99) is about 420 px wide; every block
needs a one-column layout that works there.

## Design decisions for this spec

1. **Same mechanism.** Each new kind is a contract payload schema, a core projector on the
   operations that can feed it, a `packages/ui` component registered in the display registry,
   and a text fallback. No new tool; `show` gains the new kinds and, for `diff`, a second handle.
2. **Sources in today's tools** (the projector reads only the stored result):

   | Kind      | Fed by                                                                                              |
   | --------- | --------------------------------------------------------------------------------------------------- |
   | `chart`   | `get_backup_subject`: backup sizes over time (one series), with the quota or the previous size trend |
   | `stat`    | `list_vms` (counts by state), `list_backups` (counts by flag), `list_plans` (counts by status)       |
   | `diff`    | Two stored results of the same operation (for example two `get_vm` reads): a structured, field-level diff rendered in the Diff view |
   | `diagram` | `list_vms` (node → VM graph, state as pills), `get_plan` (ordered step flow)                         |

   A kind an operation cannot feed falls back to the operation's default, with a note, as today.
3. **`show` for diff** takes `{ handle, against, kind: "diff" }`; both handles must be steps of
   the same operation in this conversation; the diff is computed by the server from the two
   stored results (a JSON field diff rendered as unified lines). The model writes no line.
4. **Chart** follows §3.1: `--chart-1`, `--chart-2`, `--chart-threshold` as aliases (no new
   colour), at most two series and one threshold, end labels, last value as text, the data also
   as a table behind a disclosure. Built on shadcn Chart (Recharts) in `packages/ui`; the existing
   `size-trend` adopts the tokens.
5. **Diagram** is laid out by the page from nodes and edges: React Flow with automatic layered
   layout (dagre), read-only (no drag, no connect), nodes are entities with state pills, edges
   carry a relation label, and the graph is also listed as text below (accessible and the
   fallback). Model-written Mermaid or any text diagram is never rendered (AC #2).
6. **Stat**: up to four numbers with labels, figures in `--fg`, never in a state hue; each number
   also appears in a cited sentence or the block's reading line.
7. **Pop-out width**: every new block has a one-column layout tested at 400 px (AC #3): the chart
   scales, the diff folds past a screen with "Open full size", the diagram switches to a
   top-to-bottom layout and scrolls inside its frame, stats wrap two by two.

## User stories

### US1: A metric as a chart, headline numbers as stats (P1)

1. Given a scripted model that calls `get_backup_subject` and `show` with kind `chart`, the
   answer shows a chart of the subject's backup sizes, with the last value as text and the data
   table behind a disclosure.
2. `list_vms` + `show` with kind `stat` shows counts by state.

### US2: A diff between two reads (P1)

1. Two `get_vm` reads of the same VM and `show { kind: "diff" }` render the field changes in the
   Diff view, folded past a screen, with "Open full size" where a page exists.

### US3: A structured diagram (P1)

1. `list_vms` + `show` with kind `diagram` renders nodes and their VMs with state pills, laid out
   automatically, and the same graph as a text list (AC #2).
2. A `show` whose input carries diagram text, nodes or edges is rejected as invalid (strict
   schema, as TASK-92).

### US4: Pop-out width (P1)

1. Each of the four blocks renders without horizontal page overflow at 400 px (tests and screens).

## Requirements

- **FR-001** Contracts: `chart`, `stat`, `diff`, `diagram` payload schemas; `show` input gains
  `against` (diff only); `qaDataPartSchemas` unchanged (still `data-display`).
- **FR-002** Core: projectors on the operations in decision 2; server-side diff of two stored
  results; limits (two series and one threshold; four stats; diff folded past 400 lines with a
  cap; diagram at most 60 nodes, then a cap line with "Open full size").
- **FR-003** UI: `ChartBlock`, `StatBlock`, `DiffBlock` (TASK-101 Diff view), `DiagramBlock`;
  registry lines; gallery entries; chart tokens declared and contrast pairs added as graphic
  pairs in `contrast-pairs.json`; token gate passes.
- **FR-004** Web: renders the new kinds in Ask and in the assistant panel, live and on reload.
- **FR-005** SSR safe: the diagram and chart render on the server without browser APIs or a
  client-only fallback is used with the text list shown first.
- **FR-006** No site data.

## Success criteria

- **SC-001** Card AC #1 to #3 pass as automated tests.
- **SC-002** Screens: each of the four blocks in Ask at 1280 px and in the panel at 400 px,
  light and dark.
- **SC-003** Existing tests, MCP golden and e2e pass.

## Out of scope

`timeline` block (TASK-69), new tools, metrics over time from the hypervisor (TASK-64/65).
