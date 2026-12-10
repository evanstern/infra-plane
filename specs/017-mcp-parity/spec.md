# Feature Specification: MCP parity — one citation view, an agent freshness tool

**Feature Branch**: `task-27-mcp-parity`

**Created**: 2026-12-10

**Status**: Draft

**Input**: Backlog TASK-27, findings F19 and F20 of the TASK-13 refactor triage
(`docs/reviews/refactor-triage-gifted-chatelet-d35479-2026-12-10-03-06-34.md`), spec 007 FR-031.

1. **F19.** The MCP `ask_question` tool (`apps/server/src/mcp/tools/qa.ts`) builds its citations
   inline, with its own `.slice(0, 300)` snippet, instead of core's `citationView`
   (`packages/core/src/app/qa.ts`), which the SSE stream and the review API use. The two can
   drift apart.
2. **F20.** The contract (`specs/007-cited-qa/contracts/qa-surfaces.md`, freshness route) promises
   an agent the freshness of its own answers, but no MCP tool exposes it; only the web route does.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - An agent and the UI see the same citations (Priority: P1)

**Independent Test**: run one scripted turn through the SSE route and one identical turn through
MCP `ask_question`; the citation objects are equal field for field (apart from ids that differ by
turn).

**Acceptance Scenarios**:

1. **Given** the same scripted answer, **Then** every MCP citation equals the matching SSE
   `CitationView` (handle, source, title, snippet, ref, updatedAt, kind, level1, level2, level3,
   level3Reason).
2. **Given** a snippet longer than the view's limit, **Then** MCP truncates it exactly as the SSE
   view does.

---

### User Story 2 - An agent can check whether its answer is still fresh (Priority: P1)

**Acceptance Scenarios**:

1. **Given** an agent's own answer, **When** it calls `get_answer_freshness { answerId }`, **Then**
   it receives the same entries as `GET /api/qa/answers/:id/freshness`.
2. **Given** another key's answer, **Then** the tool refuses (forbidden), and the refusal is
   audited.
3. **Given** an unknown or malformed id, **Then** the tool refuses (not found).
4. **Given** a cited source that moved on, **Then** the entry's `state` is `stale` with both
   versions, as on the web route.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `ask_question` MUST build citations with core's exported `citationView` (one view
  definition for SSE, review, and MCP). Its de-duplication of handles stays.
- **FR-002**: A new read-only MCP tool `get_answer_freshness` MUST take `{ answerId }`, call
  `qaService.freshness(caller.actor, answerId)`, return `{ items: FreshnessEntry[] }`, and map
  `QaError` to a tool refusal like the other Q&A tools. It is audited by the existing audited-tool
  wrapper with the answer id as target.
- **FR-003**: Core MUST export `citationView` (and its types) from its package index if it does
  not already.
- **FR-004**: `specs/007-cited-qa/contracts/qa-surfaces.md` MUST get a dated amendment note adding
  the `get_answer_freshness` row and stating that MCP citations are `CitationView`s.

## Success Criteria *(mandatory)*

- **SC-001**: A test compares MCP and SSE citations for one turn.
- **SC-002**: Tests cover own answer, another key's answer, and unknown id for the freshness tool.
- **SC-003**: `pnpm check` and the e2e suite pass.

## Assumptions

- The tool name follows the existing snake_case MCP names.
- An operator session has no MCP access (MCP is agent-key only), so the operator rule of the web
  route does not apply here.
