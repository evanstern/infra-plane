# Assistant capabilities, tools and chat displays

Status: proposal, 2026-12-11. The decisions are proposed as ADR-0022 to ADR-0025 (TASK-89).
Once an ADR is accepted it wins over this note; until then nothing here is binding.

Read from `main` at `b39a33a`.

## Problem

- The chat (`packages/core/src/app/qa.ts`) retrieves, then answers with citations. The model
  never calls a tool. The LLM port (`ports/llm-provider.ts`) has no tool-call type.
- The MCP server (`apps/mcp`) registers 18 audited tools by hand. Parity with the UI is kept
  by spec 017, not by construction.
- The stream carries three data parts (`data-sources`, `data-sentence`, `data-abstain`). It
  has no tool parts and no way to show a table, a chart, a log or a diagram.
- The operator wants the chat available on any page as a pop-out, with context and tools
  tailored to the view, and wants every tool and display pluggable under ADR-0005.

## Proposal in seven points

1. **One capability registry in the core.** A capability is a typed operation over a port.
   MCP tools, chat tools and UI actions are generated from it.
2. **Four effect classes:** `read`, `ui`, `record`, `change`.
3. **A chat tool loop owned by the core.** Tool calling is an optional LLM feature
   (ADR-0006). A model without it keeps the retrieve-then-answer path.
4. **Tool results are cited evidence.** Each read result becomes a live chunk with a handle,
   so ADR-0010 covers tool answers unchanged.
5. **Display blocks.** The model picks the shape; the data comes from a tool result by
   reference. The model never writes a row or a point.
6. **Assist profiles per view, as data.** A route declares context, tools, intents and
   suggestions. No view gets bespoke tools.
7. **MCP both ways.** The MCP server is generated from the registry. External MCP servers
   plug in at three assurance levels.

## The capability definition

In code the type should be named `Operation`, because ports already use `capabilities()` for
feature flags.

| Field             | Meaning                                                    |
| ----------------- | ---------------------------------------------------------- |
| `id`              | Stable dotted name; the MCP tool name with underscores     |
| `input`, `output` | zod schemas from `packages/contracts` (ADR-0021)           |
| `effect`          | `read`, `ui`, `record` or `change`                         |
| `requires`        | The port and the feature flag it needs                     |
| `display`         | Default display block for the output                       |
| `evidence`        | How the output becomes a cited chunk: locator and version  |
| `audit`           | Which input fields form the audit target                   |
| `run(ctx, input)` | The handler; receives ports and the actor, never a surface |

A capability whose `requires` is not met by the configured adapter is left out of every tool
set.

## Effect classes

| Class    | Touches                                            | Confirmation                              |
| -------- | -------------------------------------------------- | ----------------------------------------- |
| `read`   | Nothing; reads through a port                      | None                                      |
| `ui`     | The operator's current page only                   | None; runs in the browser                 |
| `record` | infra-plane's own records (snooze, dismiss, label) | One confirm in chat, listing every record |
| `change` | An external system                                 | Plan, approve, apply (ADR-0009)           |

`change` capabilities are action kinds of `plan_change`, not separate tools. In chat the
model can call `plan_change` and never `apply_change`; the operator's click applies the plan.
Agents on MCP keep `apply_change`, which accepts only an approved plan id.

## The chat tool loop

1. The API receives the turn with the conversation id, the profile id and a context snapshot
   of ids.
2. The core resolves the tool set: profile capabilities, filtered by port features and by
   the actor's permissions.
3. The LLM port streams text and tool-call requests.
4. The core validates each call against the zod input, runs it, and records the output as a
   live chunk with a handle.
5. The stream carries a tool part for each call and a display part for each shown result.
6. The loop ends on an answer or at the step limit (proposed: 8 calls, the existing 120 s
   deadline).
7. Sentences are validated at levels 1 to 3 as today.

The AI SDK's `streamText` stays out of the core (ADR-0018).

## Tool catalog by domain

| Domain             | Port; first adapter                   | Reads                                                     | Changes (plan kinds)                      | Card             |
| ------------------ | ------------------------------------- | --------------------------------------------------------- | ----------------------------------------- | ---------------- |
| Knowledge          | Context source; Akashic               | search, fetch, freshness                                  | none                                      | built            |
| Hypervisor         | Hypervisor; Proxmox VE                | nodes, VMs, snapshots, task log                           | power, snapshot, rollback, backup         | built            |
| Hypervisor, deeper | same port, new feature flags          | metrics over time, storage, task history, VM config       | snapshot delete                           | TASK-64, TASK-65 |
| Storage (NAS)      | new Storage port; the NAS's web API   | pools, volumes, disk health, shares, snapshots, backups   | share snapshot, run a backup task (later) | TASK-43          |
| Containers         | new Container port; Docker            | stacks, containers, images, logs, stats                   | restart, deploy through the runner        | TASK-45, TASK-59 |
| Logs               | new Log-query port; the central store | query by time, source, level, text; counts over time      | none                                      | TASK-67          |
| Health and alerts  | Health port                           | checks, firing alerts, silent checks                      | acknowledge (`record`)                    | TASK-66, TASK-68 |
| DNS and proxy      | DNS and Proxy ports                   | records, routes, diff against the repo                    | changes by pull request                   | TASK-62          |
| Estate and inbox   | record store                          | inbox items, ranking reason, coverage cells, dependencies | snooze, dismiss, label (`record`)         | TASK-46, TASK-47 |
| History            | Context source over git and the board | commits, pull requests, tasks, ADRs                       | none                                      | TASK-50          |

Two tools are not about infrastructure. `show` asks for a display of an earlier result by
handle, with view options and no data. `ui.*` intents (`select`, `filter`, `highlight`,
`navigate`) act on the page; each view declares which it supports.

The NAS adapter is in-process and read-only first, with a dedicated low-privilege account,
and parses every response with zod. Community MCP servers for NAS products are young and some
expose deletes; the Storage port keeps the choice reversible.

## MCP

**Serving.** `apps/mcp` registers one tool per capability by walking the registry, with
today's audit wrapper. An agent key carries a tool set, the same object a view's profile
uses.

**Consuming.**

| Level | The server acts as                        | Trust                                                       |
| ----- | ----------------------------------------- | ----------------------------------------------------------- |
| 1     | A context source (`search`, `fetch`)      | Cited and validated like any source                         |
| 2     | The backend of a typed port               | Same as an in-process adapter; results parsed with zod      |
| 3     | Pass-through tools, `ext.<server>.<tool>` | Low: untrusted output; `change` unless configured as `read` |

Level 3 waits for the MCP auth gateway (TASK-73). Its results render as a table or text
only, and a server's own `readOnlyHint` is not believed.

MCP Apps (stable 2026-01-26) could later serve infra-plane's displays to other hosts.
Rendering third-party MCP Apps inside infra-plane's chat is not proposed.

## Display blocks

A display part holds a kind, the handle of the tool result it shows, and view options. The
server fills the rows, points or lines from the stored result.

| Kind       | Shows                                          | Built from                            | Phase |
| ---------- | ---------------------------------------------- | ------------------------------------- | ----- |
| `table`    | Rows with typed columns                        | shadcn Table                          | 1     |
| `entity`   | One VM, service, share or disk                 | `status-badge`, Card                  | 1     |
| `log`      | Timestamped lines; can follow a live task      | `log-stream`                          | 1     |
| `plan`     | The plan card with the approve guard           | `plan-card`, `approve-guard`          | 1     |
| `steps`    | The tool calls of a turn                       | Tool, Task, Chain of Thought patterns | 1     |
| `chart`    | A time series or a comparison                  | shadcn Chart, `size-trend`            | 2     |
| `diff`     | A unified diff                                 | Code Block                            | 2     |
| `diagram`  | A graph of nodes and edges, or an ordered flow | React Flow with automatic layout      | 2     |
| `stat`     | Up to four headline numbers                    | Card                                  | 2     |
| `timeline` | Events on a time axis                          | to design (TASK-69)                   | 3     |

Adding a display: a payload schema in `packages/contracts`, a component and one registry
line in `packages/ui`, and a text fallback for MCP clients and unknown kinds. No core, API or
prompt change.

Limits: 200 rows or 500 log lines per block, then a link to the full page with the same
filter. Diagrams are structured graphs, not model-written Mermaid. Every display needs a
one-column layout for the pop-out.

## Assist profiles

Each route exports a profile; the pop-out reads the deepest matched route's profile.

| Part          | What it is                                                           |
| ------------- | -------------------------------------------------------------------- |
| `id`          | Stable name, stored on each turn                                     |
| `context`     | A zod schema of ids: selection, filters, visible entities            |
| `tools`       | Capability ids the view puts first, plus its `record`/`change` kinds |
| `intents`     | `ui.*` actions the page can perform                                  |
| `suggestions` | Starter prompts, which may use the selection                         |
| `preamble`    | Two or three sentences on what the view is for                       |

Rules:

- Context is ids, never facts. The server re-reads through ports.
- Reads are prioritised, not removed. Every profile includes the base set.
- Writes are scoped to the view.
- A turn sees at most about 15 tools; an eval checks tool choice (TASK-52).
- The prompt field shows the context as a removable chip.
- A pop-out conversation is an ordinary conversation, with profile and context stored per
  turn.

The pop-out panel itself is designed in the product spec.

## Safety

- A chat tool call runs as the signed-in operator, recorded with `via: assistant` and the
  conversation and turn ids.
- Tool output, log lines, source content and pass-through results are untrusted data. No
  tool result can change the tool set mid-turn.
- Capabilities return names and states of secrets, never values; outputs pass key-based
  redaction before they reach the model or the stream.
- Every call is audited from the registry, so chat calls get the wrapper MCP calls have now.
- Fixtures and examples use placeholders (ADR-0002).

## Open decisions for the operator

| #   | Decision                             | Recommendation                       |
| --- | ------------------------------------ | ------------------------------------ |
| 1   | How the assistant writes own records | One confirm in chat                  |
| 2   | What a profile does to tools         | Prioritise reads, restrict writes    |
| 3   | The NAS adapter                      | In-process, read-only, behind a port |
| 4   | Diagrams in chat                     | Structured graphs                    |
| 5   | Pass-through MCP tools               | After the auth gateway (TASK-73)     |

## References

- ADR-0005, 0006, 0008, 0009, 0010, 0015, 0018, 0019, 0021.
- AI SDK UI message parts: <https://ai-sdk.dev/docs/reference/ai-sdk-core/ui-message>.
- AI Elements: <https://ui.shadcn.com/docs/ai-elements>.
- MCP Apps: <https://modelcontextprotocol.io/extensions/apps/overview>.
