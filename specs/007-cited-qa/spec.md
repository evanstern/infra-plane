# Feature Specification: Cited Q&A over knowledge sources

**Feature Branch**: `task-13-cited-qa`

**Created**: 2026-12-09

**Status**: Draft

**Input**: Backlog TASK-13, slice 2 of infra-plane. The operator set the slice order under TASK-5
on 2026-12-09: VM lifecycle, then cited Q&A, then backup proof. "An operator or agent asks a
question in plain language. The answer is drawn from knowledge sources queried in place
(ADR-0007) and from live state, and every claim cites its source (ADR-0010)."

## Context

This is infra-plane's second vertical slice (ADR-0004). It is the first slice to use a language
model, and it builds the knowledge layer every later slice cites from.

It reuses slice 1's foundations: operator sign-in, agent credentials, the API, the UI shell,
the MCP server, the record store and the audit log. It adds no write to any hypervisor or
knowledge source, so the write gate (ADR-0009) has no new action in this slice.

Three decisions bind this slice:

- **ADR-0006:** every model call goes through the LLM provider port. The baseline adapter speaks
  the OpenAI-compatible Chat Completions API. No feature may depend on one vendor's model.
- **ADR-0007:** sources are queried where they live, through a context-source port with `search`
  and `fetch`. No content is copied into infra-plane beyond a short-lived cache.
- **ADR-0010:** citations are app-owned: handles, inline markers, three levels of validation,
  visible results and abstention.

**Native provider citations are out of scope.** Operator decision, 2026-12-09: this slice uses
no native citation feature of any vendor. ADR-0010 item 6 stays deferred.

The same two actors from slice 1 use this slice:

- **Operator**: a signed-in person.
- **Agent**: an automated client calling infra-plane's agent tools with its own credential.

Both can ask questions. Neither can change a source through this slice.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Ask a question and get a cited answer (Priority: P1)

An operator types a question in plain language, for example "which VMs run the media services,
and where is that documented?". infra-plane searches the configured sources, then streams an
answer. Each claim carries a citation chip. A chip shows whether the citation is supported,
unsupported or still being checked. Hovering a chip shows the snippet, the source, the version,
the last-updated time and a link to the original.

**Why this priority**: This is the slice. Every other story refines it. It also proves the LLM
provider port, the context-source port and the citation model end to end.

**Independent Test**: Configure one documentation source with a known fact and a fake model
adapter that answers with a known citation. Ask a question whose answer is that fact. Confirm
the answer streams, the chip resolves to supported, and the hover shows the original at its
version. Repeat through the agent tool and confirm the same answer and citations.

**Acceptance Scenarios**:

1. **Given** a configured source that holds the answer, **When** the operator asks the question,
   **Then** the answer streams with an inline citation chip on each claim, and each chip links to
   the cited original at its version.
2. **Given** a streaming answer, **When** the model cites a handle that was not supplied in this
   turn, **Then** that citation is removed before display and the claim is flagged as uncited
   (validation level 1).
3. **Given** an answer that quotes a source, **When** the quoted text does not match the cited
   chunk, **Then** the citation is marked unsupported before display (validation level 2).
4. **Given** a displayed answer, **When** the background judge finishes, **Then** each chip moves
   from checking to supported or unsupported without a reload (validation level 3).
5. **Given** a factual sentence with no citation, **When** the answer is displayed, **Then** the
   sentence is flagged as uncited.
6. **Given** an agent with a valid credential, **When** it calls the question tool, **Then** it
   receives the answer text, the citations with their validation state, the answer record id and
   the conversation id, and the call is audited.
7. **Given** an answered question, **When** the operator asks a follow-up in the same
   conversation, **Then** the answer may cite chunks from earlier turns by their original
   handles, new chunks get new handles, and no handle is reused for a different chunk.

---

### User Story 2 - Abstain instead of guessing (Priority: P1)

When nothing retrieved supports an answer, infra-plane says so. It names the sources it searched,
and any that did not respond in time. It never presents an uncited answer as fact.

**Why this priority**: Constitution principle IV is "cite or abstain". An answer system that
guesses when sources are silent is worse than none for operations work.

**Independent Test**: Ask a question no configured source can answer. Confirm the reply abstains
and names the sources searched. Make one source time out and confirm the reply names it.

**Acceptance Scenarios**:

1. **Given** no source returns a relevant hit, **When** the operator asks, **Then** the reply
   states that no source supports an answer and lists the sources searched.
2. **Given** a source that exceeds its deadline, **When** the operator asks, **Then** the answer
   uses the sources that responded and names the source that timed out.
3. **Given** every source is unreachable, **When** the operator asks, **Then** the reply abstains
   and names every source as unreachable. No model call is made.
4. **Given** the model writes an answer whose citations all fail level 1 or level 2, **When** the
   answer is checked, **Then** the reply is replaced by an abstention.

---

### User Story 3 - Know when a citation is stale (Priority: P2)

A cited source may have changed since the version that was cited. The chip shows a stale badge
when the source's current version differs from the cited version. For a repository source, that
means the indexed commit differs from the repository's current head.

**Why this priority**: Operations documentation drifts. A citation to an outdated runbook looks
authoritative and is not. This story makes drift visible at the point of use.

**Independent Test**: Cite a document at one version, then advance the source to a new version.
Open the answer again and confirm the stale badge appears with both versions.

**Acceptance Scenarios**:

1. **Given** a citation to a source at version V1, **When** the source's current version is V2,
   **Then** the chip shows a stale badge naming V1 and V2.
2. **Given** a source that cannot report its current version, **When** the chip is shown,
   **Then** the chip shows "version unknown" instead of a stale or fresh state.

---

### User Story 4 - Review what was asked and cited (Priority: P3)

The operator opens a list of past conversations. Each conversation shows its turns in order. Each
turn shows who asked, when, which sources were searched, which chunks were cited and the final
validation state of each citation. Each turn is one answer record (ADR-0011).

**Why this priority**: The answer record is the audit trail for every answer. It also lets the
operator see whether citation quality is good enough to trust. It is not needed to ask a
question.

**Independent Test**: Hold one conversation of two turns as an operator and one single-turn
conversation as an agent. Open the list and confirm both conversations appear, with every turn
showing actor, time, sources searched, citations and validation results.

**Acceptance Scenarios**:

1. **Given** past conversations, **When** the operator opens the list, **Then** each turn shows
   actor, time, sources searched, sources that timed out, citations and each citation's final
   validation state.
2. **Given** an answer record, **When** the operator opens it, **Then** each citation links to the
   original at the cited version.

### Edge Cases

- The model gateway is unreachable or returns an error: the reply says the model is unavailable,
  shows the retrieved sources without an answer, and records the failure.
- The model writes a marker in a malformed form (for example `[S 1]` or `[s1]`): the marker is
  treated as uncited text, not guessed.
- A cited chunk is longer than the hover can show: the hover shows the matched span with context
  and a link to the original.
- Two sources disagree: both citations are shown. When one of them is live state, live state
  wins (ADR-0007), and the answer says so.
- The level-3 judge is unreachable: chips stay at checking, then show "not verified" after the
  judge deadline. They never show supported without a judgment.
- A question contains a credential or other secret: the question is sent to the model as typed.
  The answer record stores it as typed. Redaction is out of scope for this slice.
- The model stops at the answer length limit (found in OC-2, 2026-12-09): the answer keeps what
  arrived, is marked cut off, and says so to the reader (FR-033).

## Requirements *(mandatory)*

### Functional Requirements

**Access**

- **FR-001**: The system MUST require operator sign-in or a valid agent credential for every
  question, exactly as slice 1 does for reads.
- **FR-002**: The system MUST audit every question, from either actor, with the actor and the
  answer record id.

**LLM provider port (ADR-0006)**

- **FR-003**: Every model call MUST go through an LLM provider port.
- **FR-004**: The baseline adapter MUST speak the OpenAI-compatible Chat Completions API, with
  streaming. The gateway address, model names and credential MUST come from deployment
  configuration.
- **FR-005**: The port MUST let the answering model and the level-3 judge model be configured
  separately.
- **FR-006**: The port MUST let an adapter declare optional capabilities. This slice MUST NOT use
  any optional capability, and MUST NOT use native citations.
- **FR-007**: A fake adapter MUST exist for tests, with scripted answers and markers.

**Context-source port (ADR-0007)**

- **FR-008**: Every knowledge source MUST implement `search(query, deadline)` and `fetch(id)` as
  ADR-0007 defines them.
- **FR-009**: `fetch` MUST return a reference to the original at a version (path at version, or a
  URI) and the last-updated time. A source MUST be able to report its current version for a
  reference, or report that it cannot.
- **FR-010**: The system MUST copy no source content into durable storage. It MAY keep a cache
  that expires within one hour.
- **FR-011**: A fake source adapter MUST exist for tests, with scripted hits, versions and delays.
- **FR-012**: The first real source adapter MUST be Akashic, a repository knowledge graph served
  over MCP. It is the only real document source in this slice (operator decision, 2026-12-09).
  Multi-source fan-out, partial results and fusion MUST still be built and MUST be tested with
  fake source adapters.
- **FR-013**: Live hypervisor state MUST be a source in this slice (operator decision,
  2026-12-09). Its adapter MUST be built on the slice-1 hypervisor port and implement the same
  `search` and `fetch` calls. Its version MUST be the time the state was read. When live state
  disagrees with a document, live state MUST win, and the answer MUST say so (ADR-0007).

  > **Amended 2026-12-10 by spec 021 (TASK-24):** the per-turn chunk budget reserves up to 4 of
  > the 16 slots for live-state chunks, so a low-ranked live chunk still reaches the model. An
  > item the budget still skips is listed on the answer record in `budgetSkipped`.

**Query path (ADR-0007)**

- **FR-014**: The system MUST route each question to the likely sources. When routing cannot
  choose, it MUST query every configured source.
- **FR-015**: The system MUST query the routed sources in parallel, each with its own deadline
  from configuration.
- **FR-016**: The system MUST answer from the sources that responded, and MUST name every source
  that timed out or failed.
- **FR-017**: The system MUST fuse the hits with Reciprocal Rank Fusion, and MUST NOT compare raw
  scores across sources.
- **FR-018**: The system MUST fetch the top fused hits and split them into chunks for the model.

**Citations (ADR-0010)**

- **FR-019**: Every chunk supplied to the model MUST get a handle (`S1`, `S2`, …). A handle MUST
  map to the source, the item id, the reference at version and the chunk text. A handle MUST be
  unique within its conversation and MUST never be reused for a different chunk.
- **FR-020**: The model MUST be instructed to write `[Sn]` after each claim. The system MUST parse
  markers from the stream.
- **FR-021**: Questions MUST belong to a conversation (operator decision, 2026-12-09). A new
  question starts a conversation. A follow-up names the conversation it continues.
  - Each turn MUST supply the model with its new chunks plus every chunk cited in earlier turns,
    under their original handles. Level 1 then holds as ADR-0010 states it: every cited handle
    was supplied in this turn.
  - Only the actor who started a conversation MUST be able to continue it.
  - A conversation MUST end after a configured number of turns. The default is 10.
  - Each follow-up MUST run the full query path again. Earlier answers MUST NOT count as
    sources.
- **FR-022**: Before display, the system MUST check that every cited handle was supplied in this
  turn (level 1) and that any quoted text matches the chunk text (level 2).
- **FR-023**: After streaming, the system MUST judge in the background whether each cited chunk
  supports its claim (level 3), through the LLM provider port.
- **FR-024**: Each chip MUST show supported, unsupported, checking or not verified. A factual
  sentence with no citation MUST be flagged.

  > **Amended 2026-12-10 by spec 016 (TASK-22):** A heading is a section label, not an uncited
  > claim: it is never flagged. A safe subset of markdown (bold, inline code, list items, link
  > text) renders in answers. Operator decision OC-2.
- **FR-025**: The hover MUST show the snippet, the source, the version, the last-updated time, a
  stale badge when the current version differs, and a link to the original.
- **FR-026**: When no chunk supports an answer, or every citation fails level 1 or level 2, the
  reply MUST abstain and list the sources searched.

**Records (ADR-0011)**

- **FR-027**: Every turn MUST produce one answer record: conversation id, turn number, actor,
  time, question, sources routed,
  sources that timed out or failed, handles supplied, citations, and each citation's validation
  result at every level.
- **FR-028**: The answer record MUST be updated when level 3 finishes. It MUST NOT store fetched
  content beyond the cited chunk text and its reference.
- **FR-029**: The answer record type MUST be added to the record-store port with a versioned
  schema, and routed through the existing routing table.

**Surfaces**

- **FR-030**: The UI MUST offer a conversation page that streams each answer with chips and
  accepts follow-ups, and a list of past conversations.
- **FR-031**: The MCP server MUST offer a question tool, which takes an optional conversation id
  for a follow-up, and a read tool for answer records and conversations. Both MUST return the
  same results as the UI.
- **FR-032**: The UI MUST use the design system (specs/002) for chips and states, including a
  state family for supported, unsupported, checking, not verified and stale.
- **FR-033**: When the model stops because it reached the answer length limit, the system MUST
  keep the answer, mark the answer record as cut off, and show a notice under the answer in the
  UI, live and on reload. The MCP question and read tools MUST return the same flag. The answer
  length limit MUST be at least 4000 tokens (operator decision, 2026-12-09, after OC-2).

### Key Entities

- **Context source**: a configured knowledge engine reached through the context-source port. It
  has a name, a deadline and routing hints.
- **Hit**: one search result from a source: id, title, optional snippet, rank.
- **Chunk**: a piece of fetched content supplied to the model, with its handle.
- **Handle**: `Sn`, unique within a conversation, mapping to source, item id, reference at version and
  chunk text.
- **Citation**: a handle plus the span of the answer it supports, with a validation result per
  level.
- **Answer record**: the per-turn audit trail defined in FR-027. It has a URN (ADR-0011).
- **Conversation**: an ordered set of turns by one actor. Its content is the answer records that
  share a conversation id. A small conversation record holds only the owner and the turn and
  handle counters (amended by the plan, data-model.md).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: The first answer token appears within 10 seconds of the question for 90% of
  questions, against the fake adapters plus configured network delay.
- **SC-002**: 100% of displayed citations pass levels 1 and 2. No unsupplied handle ever reaches
  the screen.
- **SC-003**: Every chip leaves the checking state within 60 seconds of the answer completing.
- **SC-004**: A question no source can answer gets an abstention 100% of the time in the test
  suite. No uncited answer is presented as fact.
- **SC-005**: One timed-out source never blocks an answer from the others beyond its own deadline.
- **SC-006**: Every turn, from either actor, has exactly one answer record and one audit entry.
- **SC-007**: No handle in any conversation in the test suite maps to two different chunks.

## Assumptions

- The model gateway is OpenAI-compatible and supports streaming. Its address and models are
  deployment configuration, never tracked values (ADR-0002).
- The level-3 judge is a small model reached through the same provider port (ADR-0010
  consequences). An NLI model is a possible later adapter, not part of this slice.
- Chunking is fixed-size with overlap. Tuning is out of scope.
- Writes to knowledge sources (ADR-0011 item 8, lessons and decisions) are out of scope.
- Redaction of secrets typed into questions is out of scope.
- Native provider citations are out of scope (operator decision, 2026-12-09).
- Sharing a conversation with another actor, and resuming one after its turn limit, are out of
  scope.
