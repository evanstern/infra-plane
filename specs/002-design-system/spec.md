# Feature Specification: Design system — Signal

**Feature Branch**: `task-9-design-system`

**Created**: 2026-12-09

**Status**: Draft

**Input**: Backlog TASK-9. Build infra-plane's design system in the direction the operator chose
in design round 1: Signal, with Inter and Geist Mono. Deliver the tokens, the font files, the
wordmark, and the anchor components (status badge, actor tag, plan/approval card, audit row,
log stream, citation chip). Decision record:
[`docs/decisions/task-9-design-direction.md`](../../docs/decisions/task-9-design-direction.md).

## Context

infra-plane's operator works through dense tables of live state and approves changes that can
destroy data. The design system gives every surface one vocabulary for state, actor and risk,
so the operator reads a screen at a glance and never mistakes a destructive plan for a routine
one.

The direction is settled. This spec does not reopen it. The decision record lists the chosen
direction, the rejected directions and why, three required modifications, and the binding
constraints C1–C11. This spec cites them and does not copy them.

**Relationship to TASK-7.** TASK-7 (slice 1, VM inventory and lifecycle actions) scaffolds
`apps/web` and decides the stack in ADR-0012 in its own pull request. This spec builds on that
stack and that app. It cannot be implemented until TASK-7 merges. It then moves TASK-7's
screens onto the anchor components, so no component ships unused except where noted.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Read state at a glance (Priority: P1)

The operator scans the inventory, plan list and audit log and tells every state apart by
lightness, icon and label, in light and dark themes, without relying on colour.

**Why this priority**: state is on every screen. Every other story uses the status badge.

**Independent Test**: open the component gallery in each theme. Apply a greyscale filter.
Confirm every state in every family is distinguishable and labelled. Run the token check and
confirm it passes.

**Acceptance Scenarios**:

1. **Given** any state from the vocabulary, **When** it is rendered as a status badge, **Then**
   it shows its icon and its label, on its assigned rung.
2. **Given** one family's states side by side in greyscale, **When** the operator compares
   them, **Then** they use at least two rungs, and states that share a rung differ in icon shape.
3. **Given** either theme, **When** the token check runs, **Then** every text pair meets 4.5:1,
   every graphic pair meets 3:1, and the rung luminance gaps meet their thresholds.

---

### User Story 2 - Tell operator from agent (Priority: P1)

Every record that names an actor shows its kind. The operator tells an operator, an agent and
an anonymous caller apart at a glance, in greyscale too.

**Why this priority**: only operators approve (FR-003 of spec 001). Misreading the actor is a
safety failure.

**Independent Test**: render the actor tag for each kind in both themes and in greyscale.
Confirm the three shapes and labels differ.

**Acceptance Scenarios**:

1. **Given** an operator, **When** shown, **Then** the tag is a solid square avatar with an
   initial, plus the subject.
2. **Given** an agent, **When** shown, **Then** the tag is a hexagon outline, plus the key name.
3. **Given** an anonymous caller, **When** shown, **Then** the tag is a dashed circle, plus the
   label "anonymous".

---

### User Story 3 - Approve a destructive plan safely (Priority: P1)

The operator opens a destructive plan. A full-width amber band marks it destructive. The card
shows the raw action and target, what will be lost, the ordered steps, the drift fingerprint
and the approver identity. Approval takes two deliberate steps.

**Why this priority**: this is the highest-stakes surface (FR-014 of spec 001).

**Independent Test**: render a `snapshot.rollback` plan. Confirm every element in the
scenarios below. Try to approve with one click and with one key press; confirm both fail.

**Acceptance Scenarios**:

1. **Given** a destructive plan, **When** shown, **Then** an amber band spans the card and
   states the action, the target and the loss in one line.
2. **Given** a destructive plan, **When** shown, **Then** "What will be lost" uses the amber
   family, never red.
3. **Given** a destructive plan, **When** the operator has not acknowledged the loss, **Then**
   the approve control is disabled.
4. **Given** the loss is acknowledged, **When** the operator activates approve, **Then** the
   approval is submitted with the plan version the operator saw.
5. **Given** the plan version, expiry or status changes after acknowledgement, **When** the card
   updates, **Then** the acknowledgement resets.
6. **Given** a non-destructive plan, **When** shown, **Then** no band appears and approve takes
   one step.

---

### User Story 4 - Read raw technical text (Priority: P2)

URNs, tool arguments, task-log lines and audit hashes appear in Geist Mono with tabular,
slashed-zero digits. The live task log streams with line numbers and a visible tail.

**Why this priority**: the operator verifies exact values before approving and while applying.

**Independent Test**: render the log stream with a running tail and a finished log, and an
audit row with a URN and a hash. Confirm the font, numerals, wrapping and copy behaviour.

**Acceptance Scenarios**:

1. **Given** raw technical text, **When** rendered, **Then** it uses `--font-mono`, which
   resolves to the self-hosted Geist Mono.
2. **Given** a running log, **When** lines arrive, **Then** they append with line numbers, the
   view follows the tail unless the operator scrolled up, and a tail indicator shows.
3. **Given** an audit row, **When** shown, **Then** it shows seq, time, actor tag, surface, tool,
   target, outcome badge, truncated plan URN and hash prefix.
4. **Given** an integrity check result, **When** shown, **Then** an intact chain and a broken
   chain each have a banner, and the first broken row is highlighted.

---

### User Story 5 - See live versus last-known data (Priority: P2)

Stale data is marked as stale on every row it affects, with "last confirmed <time>". Citation
chips show supported, unsupported, checking and stale.

**Why this priority**: the operator must never act on stale data (FR-006 of spec 001), and
must see citation quality (ADR-0010).

**Independent Test**: render a stale inventory group and the four citation chip states, with
one chip's hover card open.

**Acceptance Scenarios**:

1. **Given** a stale row, **When** shown, **Then** the row is on the sunken fill, its status
   badge carries the stale marker, and no write actions show.
2. **Given** a citation, **When** shown, **Then** the chip shows its handle and state; hovering
   or focusing opens a card with snippet, source, version, last-updated time and a stale badge
   when the source changed.

---

### User Story 6 - Recognise the product (Priority: P3)

The wordmark appears in the app shell, the sign-in page and the favicon, in both themes.

**Independent Test**: load the shell and sign-in page in each theme; check the favicon.

**Acceptance Scenarios**:

1. **Given** either theme, **When** the shell renders, **Then** the wordmark shows the two
   offset planes and "infra-plane", legible at header size.
2. **Given** a browser tab, **When** the app loads, **Then** the favicon shows the planes mark.

### Edge Cases

- A state value the vocabulary does not know: render a neutral badge with the raw value as its
  label, and log a development warning. Never render a blank badge.
- An agent key name or snapshot description that contains markup or very long text: render it
  as text, truncate with an ellipsis, and show the full value in a tooltip.
- The operator's system prefers dark: start in dark. An explicit theme choice overrides the
  system preference and persists.
- Fonts fail to load: fall back to `ui-sans-serif` and `ui-monospace`. Layout must not break.
- A log stream of thousands of lines: render only the visible window.

## Requirements *(mandatory)*

### Functional Requirements

**Tokens and themes**

- **FR-001**: Define every colour, radius, spacing step, shadow and font as a CSS custom
  property, exposed to Tailwind 4 through `@theme`.
- **FR-002**: Provide a light theme and a dark theme. Select the theme with a `data-theme`
  attribute on the root element. Default to the system preference; persist an explicit choice.
- **FR-003**: Meet 4.5:1 contrast for every text pair and 3:1 for every graphic pair, in both
  themes, including badge text on badge fill.
- **FR-004**: Define three status rungs, pale, mid and solid, in both themes. Pale marks an
  inactive or terminal-neutral state. Mid marks a healthy or settled state. Solid marks a state
  that needs attention or is in flight.
- **FR-005**: Separate adjacent rungs by a luminance contrast ratio of at least 1.4:1, and pale
  from solid by at least 2.5:1, in both themes, for every hue family.
- **FR-006**: Reserve the amber family for destructive markers and destructive consequences.
  Reserve the red family for failure and refusal.
- **FR-007**: Check FR-003, FR-005 and FR-006 with a script that runs in `pnpm check` and in CI.

**Fonts and wordmark**

- **FR-008**: Self-host Inter and Geist Mono as woff2 files with their OFL-1.1 licence texts.
  Load no font from a third-party host at run time.
- **FR-009**: Render raw technical text in Geist Mono with tabular and slashed-zero numerals.
- **FR-010**: Provide the wordmark as a React component and as static SVG files: full colour,
  monochrome, and a planes-only mark for the favicon.

**Anchor components**

- **FR-011**: Provide a status badge that takes a family and a state, and renders the icon,
  label and rung from one state table. The table assigns rungs so that each family uses at
  least two rungs, no rung holds more than three states of one family, and states that share a
  rung differ in icon shape.
- **FR-012**: Provide an actor tag for operator, agent and anonymous, distinct by shape and
  label (decision record C6).
- **FR-013**: Provide a plan/approval card that shows status, actor, raw action and target,
  steps in order, drift fingerprint, expiry countdown and approver identity. For a destructive
  plan, add the amber band, the loss list and the two-step approve guard.
- **FR-014**: The two-step guard MUST require an explicit acknowledgement before approve is
  enabled. It MUST reset when the plan version, status or expiry changes. Both steps MUST be
  reachable by keyboard, and no single key press or click MUST approve a destructive plan.
- **FR-015**: Provide an audit row and an integrity banner (intact and broken variants).
- **FR-016**: Provide a log stream with line numbers, timestamps, tail following, a tail
  indicator, a copy action and windowed rendering.
- **FR-017**: Provide a citation chip in four states with a hover card, reachable by keyboard
  focus as well as by hover.
- **FR-018**: Provide a stale marker for rows and badges with "last confirmed <time>".
- **FR-019**: Build components on shadcn/ui (Radix) primitives and Lucide icons. Draw a custom
  icon only where Lucide has no matching shape, and match Lucide's grid and stroke.

**Adoption and documentation**

- **FR-020**: Move every TASK-7 screen that shows a state, an actor, a plan, an audit row or a
  task log onto the anchor components.
- **FR-021**: Provide a component gallery route, available to signed-in operators, that renders
  every component and every state in both themes.
- **FR-022**: Document the tokens, the state table and each component's use in
  `docs/design/design-system/README.md`.
- **FR-023**: Use only placeholder data in the gallery, tests and docs (decision record C1).

### Key Entities

- **Token**: a named CSS custom property with a value per theme.
- **Rung**: pale, mid or solid; a lightness band shared by all hue families.
- **State entry**: family, state, icon, label, hue family and rung.
- **Contrast pair**: a foreground token, a background token and the minimum ratio it must meet.

## Success Criteria *(mandatory)*

- **SC-001**: The token check passes in both themes, with zero pairs below threshold.
- **SC-002**: Every state in the vocabulary renders with an icon and a label; a greyscale
  screenshot of the gallery shows no two same-family states with the same rung and icon.
- **SC-003**: No TASK-7 screen renders a state, actor, plan, audit row or log without the anchor
  component, checked by a source search in review.
- **SC-004**: A destructive plan cannot be approved by a single click or key press, verified by
  an automated test.
- **SC-005**: The built app makes no request to a font CDN, verified by a Playwright network
  check.
- **SC-006**: The CI data scan passes on the pull request.

## Assumptions

- TASK-7 merges first. It provides `apps/web`, Tailwind 4, shadcn/ui and ADR-0012.
- The anchor components live in `apps/web`. No second consumer exists, so a separate package
  is not needed yet.
- The citation chip has no product consumer until the cited-answer slice. It ships in the
  gallery only.
- Round-1 hex values are a starting point, not final tokens. The mid rung is new.

## Amendment note (2026-12-09)

TASK-10 (spec 004) added the Node, VM lock and Agent key families. The state table now holds 35
entries in 10 families. The `offline` state joined the reserved danger states. The T034 stock-badge
exception is closed. The accepted text above is unchanged.

## Note (2026-12-09)

FR-016's live log timestamps are delivered by spec 005 (`specs/005-log-timestamps/`): the server
captures a receive time for each line during apply. The text above is unchanged.
