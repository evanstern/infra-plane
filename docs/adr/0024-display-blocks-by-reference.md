---

number: 0024
title: Display blocks are filled by reference to a tool result
date: 2026-12-11
status: Accepted
tags: [architecture, assistant, chat, ui]
---

# ADR-0024: Display blocks are filled by reference to a tool result

## Context

The operator wants answers shown as tables, logs, charts and diagrams, not only prose. If the
model wrote the rows or points, it could invent them, and a cited answer would carry
uncited data. The stream (ADR-0018) has no way to show a block, and the components exist as
patterns in the shared UI package (ADR-0019).

## Decision

1. **The model picks the shape; the data comes from a tool result by its handle.** The model
   never writes a row, a point or a line. The server fills the block from the stored result
   (ADR-0023).
2. **A display part is a kind, a handle and view options.** It holds no data.
3. **Kinds and phases.**

   | Kind       | Shows                                          | Phase |
   | ---------- | ---------------------------------------------- | ----- |
   | `table`    | Rows with typed columns                        | 1     |
   | `entity`   | One VM, service, share or disk                 | 1     |
   | `log`      | Timestamped lines; can follow a live task      | 1     |
   | `plan`     | The plan card with the approve guard           | 1     |
   | `steps`    | The tool calls of a turn                       | 1     |
   | `chart`    | A time series or a comparison                  | 2     |
   | `diff`     | A unified diff                                 | 2     |
   | `diagram`  | A graph of nodes and edges, or an ordered flow | 2     |
   | `stat`     | Up to four headline numbers                    | 2     |
   | `timeline` | Events on a time axis                          | 3     |

4. **Limits.** A table shows at most 200 rows and a log 500 lines; past that, a cap line
   names both numbers and links to the full page with the same filter. A chart shows two
   series and a threshold, with the data also as a table behind a disclosure. A stat shows
   four numbers, each also in a cited sentence.
5. **Diagrams are structured graphs, laid out by the page.** Operator, round 2 answer 4:
   "Agreed: structured graphs". The model never writes diagram text or Mermaid. The page
   lays out the nodes and edges with their state as pills.
6. **Every block has** a caption, the handle's source as a citation, a one-column layout that
   works at panel width, an "Open full size" link where a page shows the same data, and a cap
   line when the result was cut.
7. **Adding a kind is four things:** a payload schema in `packages/contracts` (ADR-0021), a
   component, one registry line in `packages/ui` (ADR-0019), and a text fallback for MCP
   clients and unknown kinds. It needs no core, API or prompt change.
8. **An unknown kind renders its text fallback.**
9. **Pass-through results render as a table or text only.** A level 3 MCP result
   (ADR-0022) never picks a richer kind.
10. **A block stays plain.** Blocks follow the product's Signal rules: one series colour, the
    threshold in neutral, states as pills.
11. **A block shown again later shows the stored result with its age.** It is not re-read
    through its port; a fresh read is a new tool call.

## Consequences

- The model cannot show a number that no tool returned, so a block is as trustworthy as the
  tool result behind it.
- Old clients and MCP clients still get text, because every kind has a fallback.
- A new kind is a small, local change, which keeps phases 2 and 3 cheap to add.
- The server must keep tool results by handle for as long as a conversation can show them.
- Operator's call (2026-12-11): a stored result is shown as it was, with its age (item 11).

## References

- ADR-0010 (handles and citations), ADR-0018 (stream), ADR-0019 (components), ADR-0021
  (contracts), ADR-0022 (registry), ADR-0023 (tool loop).
- `docs/design/assistant/capabilities.md`: Display blocks.
- `docs/decisions/task-96-product-ia.md`: round 2 answer 4.
- `docs/design/product/SPEC.md` section 11.11.
