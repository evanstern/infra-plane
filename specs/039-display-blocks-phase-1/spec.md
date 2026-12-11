# Feature Specification: Display blocks, phase 1 (table, entity, log, steps)

**Feature Branch**: `claude/project-thread-k8jklu` (TASK-92, wave 1 product build sweep, lane B)

**Created**: 2026-12-11

**Status**: Draft

**Input**: Backlog TASK-92. "Tool results render in chat as typed displays, with data taken from
the result by reference. Display schemas in packages/contracts; one data-display stream part; a
display registry and components in packages/ui; text fallbacks for MCP and unknown kinds; the
show tool; Tool, Task and Chain of Thought patterns copied from AI Elements." Architecture:
ADR-0024 (accepted 2026-12-11). Product: SPEC.md section 11.11; design system: additions
proposal sections 4.10 and 4.12. The `plan` block is TASK-93; phase 2 kinds are TASK-95.

## Context

TASK-91 built the tool phase: the model calls the nine `chat.base` read operations, each result
becomes a redacted, capped live chunk, the stream carries `data-tool` parts and Ask shows a steps
line. The structured result itself is not kept: only its capped JSON text lives in the chunk.

ADR-0024 decides: the model picks the kind, the data comes from a tool result by its handle, the
model never writes a row, point or line; a display part is a kind, a handle and view options, and
holds no data the model wrote; limits 200 rows and 500 log lines with a cap line; every block has
a caption, its source as a citation, a one-column layout, "Open full size" where a page shows the
same data, and a cap line; adding a kind is a contract schema, a component, one registry line
and a text fallback; an unknown kind renders its text fallback; a block shown again shows the
stored result with its age.

## Design decisions for this spec

1. **Stored results.** Each tool step keeps its redacted structured result on the answer record
   (`toolCalls[].result`, server-side only, capped at 256 KB; over the cap the step stores
   `resultCut: true` and the first part that parses). The stream and the answer view never send
   `result` to the browser; they send display payloads built from it.
2. **The model asks with `show`.** A new `ui`-free, data-free operation `show` is in `chat.base`
   during the tool phase: input `{ handle, kind?, caption?, columns?, filter? }`, a strict zod
   object, so a call carrying rows, values or any unknown key is rejected as invalid input. It
   writes nothing and reads nothing; it records a display request.
3. **Server-side projection.** Each operation in `chat.base` declares `display`: its default
   kind and a projector `(result, options) => payload` in the core. The server builds the payload
   from the stored result of the step whose handle was named. The model's `kind` must be one the
   operation's projector supports; otherwise the default is used and the step notes it.
4. **Defaults.** `list_nodes`, `list_vms`, `list_snapshots`, `list_plans`, `list_backups` →
   `table`; `get_vm`, `get_backup_subject`, `get_plan` → `entity`; `get_task_log` → `log`. A turn's
   tool calls are also offered as one `steps` block (the TASK-91 steps line becomes this block's
   folded form, plus the "Raw result" disclosure of §4.10, showing the stored redacted result).
5. **Where blocks sit.** Blocks render after the answer text in the order the model asked for
   them, each citing the handle it shows; a sentence citing that handle keeps its chip.
6. **Fallbacks.** Every payload has a text fallback built by the same projector (a plain-text
   table, a fact list, the log lines). MCP `ask_question` returns displays as their text
   fallbacks. An unknown kind in the browser renders the fallback.

## User stories

### US1: The answer shows the data as a table, an entity or a log (P1)

1. Given a scripted model that calls `list_vms` and then `show` on its handle, the Ask answer
   renders a `table` block: caption, typed columns (state as pills, numbers right-aligned in
   mono), the citation chip for the handle, and "Open full size" linking to the VMs page.
2. `get_vm` + `show` renders an `entity` block; `get_task_log` + `show` renders a `log` block in
   the built log well.
3. Over 200 rows (or 500 log lines) the block shows the first 200 (500) and the cap line
   "Showing 200 of 1,240 rows. Open the full page with this filter."
4. Reloading the conversation shows the same blocks from the stored result, with its age.

### US2: The model cannot put data into a block (P1)

1. A `show` call with any field beyond `handle`, `kind`, `caption`, `columns`, `filter` is
   rejected as invalid input, audited as refused, and no block is shown.
2. A `show` call naming a handle that no tool step of this conversation produced is refused.
3. `columns` may only name fields present in the result; `filter` may only narrow rows by
   equality on such fields. A test proves every value in a payload exists in the stored result.

### US3: Unknown kinds and MCP degrade to text (P2)

1. A `data-display` part with a kind the web registry does not know renders its text fallback.
2. MCP `ask_question` includes each display as its text fallback.

### US4: The steps block (P2)

1. The steps line from TASK-91 gains the "Raw result" disclosure per row, showing the stored
   redacted JSON in a sunken well; it is built on the AI Elements Tool pattern in `packages/ui`.

## Requirements

- **FR-001** Contracts: `displayPartSchema` (`data-display`: id, kind, handle, caption, payload,
  cap `{ shown, total } | null`, fallbackText, asOf, openFullSize href | null), per-kind payload
  schemas (`table`, `entity`, `log`, `steps`), added to `qaDataPartSchemas`.
- **FR-002** Core: `Operation.display` (default kind, supported kinds, projector, open-full-size
  href builder), `show` operation, stored `result` on steps, `displays` on the answer record,
  `display` QaEvent.
- **FR-003** API maps `display` events to `data-display` parts; the answer view carries displays,
  never raw results.
- **FR-004** `packages/ui`: block frame (§4.12), `TableBlock`, `EntityBlock`, `LogBlock`,
  `StepsBlock`; a display registry (`kind → component`) with the text fallback for unknown kinds;
  gallery entries; token and contrast checks pass (AC #4).
- **FR-005** apps/web renders blocks in Ask answers, live and on reload.
- **FR-006** Tool output stays untrusted: payload strings render as text, never HTML.
- **FR-007** No site data; fixtures use placeholders.

## Success criteria

- **SC-001** Card AC #1 to #4 pass as automated tests.
- **SC-002** Screens: Ask with a table, an entity and a log block, at 1280 px and 390 px, light
  and dark, compared with the confirmed design (`docs/design/product/confirmed/`).
- **SC-003** Existing Q&A, MCP golden (`tools/list` is unchanged: `show` is chat-only) and e2e
  tests pass.

## Out of scope

`plan` block and writes (TASK-93), phase 2 kinds (TASK-95), the panel (TASK-99), profiles
(TASK-94).
