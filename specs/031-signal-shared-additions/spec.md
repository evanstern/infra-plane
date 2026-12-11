# Feature Specification: Signal additions shared by the product screens

**Feature Branch**: `claude/project-thread-moenit` (task TASK-101)

**Created**: 2026-12-11

**Status**: Draft

**Input**: TASK-101, scoped by `docs/design/design-system/additions-proposal.md` (§1.4, §1.5,
§1.6, §4.1 "Count as text", §4.4, §5 TASK-101 row) and `docs/design/product/SPEC.md` §16.

## Context

The product design (TASK-96) adds many screens. Most of their design-system pieces land with
the card that builds the screen. A few rules and pieces are shared by several cards and owned
by none of them. This feature lands those, so each later card only adds its own state family
and components:

- the reserved-hue change that lets `expired` and `down` use the danger hue;
- a fifth state-table rule: states on the solid rung that one view shows together do not share
  an icon, unless they also share a hue;
- the icon changes to the built Backup flag family that rule asks for (operator question Q5);
- the Diff view component;
- the count-as-text pattern;
- the gallery sections and README entries for all of the above.

No colour is added. No state family is added: the families that use `expired` (Expiry) and
`down` (Check) land with TASK-41 and TASK-98.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - The token check guards the new rules (Priority: P1)

A builder of a later card adds a state. The token check tells them at once if the state breaks
the reserved-hue rule or puts a solid-rung icon beside an identical icon on a different hue in
a view that shows both families.

**Why this priority**: every later card in the product build adds states; the rules must be
enforced before they do.

**Independent Test**: run the token check on the built table (passes), then on deliberately
broken copies of the table (each fails with a message naming the rule and the states).

**Acceptance Scenarios**:

1. **Given** the built state table with this feature's changes, **When** the token check runs,
   **Then** it passes.
2. **Given** a test state named `expired` or `down` on the danger hue, **When** the check runs,
   **Then** rule 4 does not fail on it.
3. **Given** a test state with any other new name on the danger hue, or any non-destructive
   state on the warn hue, **When** the check runs, **Then** rule 4 fails and names the state.
4. **Given** two families listed together in one view set, with one solid-rung state each on
   the same icon and different hues, **When** the check runs, **Then** rule 5 fails and names
   the view, the icon and both states.
5. **Given** the same pair but on the same hue, **When** the check runs, **Then** rule 5 passes.
6. **Given** a view set that names a family not yet in the state table, **When** the check
   runs, **Then** that family is skipped without failing.

---

### User Story 2 - The Diff view shows a change without alarm (Priority: P2)

An operator reads a change (a plan's raw change, later a drift or a DNS preview) and can tell
added from removed lines by mark, strike-through and a word a screen reader announces, without
any red or amber.

**Why this priority**: the plan page, drift evidence, DNS preview and the `diff` display block
all reuse it.

**Independent Test**: render the Diff view in the gallery in both themes with a sample change.

**Acceptance Scenarios**:

1. **Given** a change with a file name, hunks, context, added and removed lines, **When** the
   Diff view renders it, **Then** it shows the file name line, each hunk header, and each line
   in mono with a one-character gutter.
2. **Given** a removed line, **Then** it has a `−` gutter mark in full ink and its text struck
   through, on the neutral pale fill, and a visually hidden "removed:" word before it.
3. **Given** an added line, **Then** it has a `+` gutter mark, sits on the ok pale fill, and has
   a visually hidden "added:" word.
4. **Given** any rendering, **Then** no red (danger) or amber (warn) token is used.
5. **Given** the two new pairs (`--fg` on `--pill-neutral-bg`, `--fg` on `--pill-ok-bg`),
   **When** the token check runs, **Then** both are declared and pass 4.5:1 in both themes.

---

### User Story 3 - Counts read as text (Priority: P3)

A count beside a link ("Inbox 8") is plain text in the muted ink with tabular numerals, and a
screen reader hears what is counted ("Inbox, 8 items need you"). There is no count bubble.

**Why this priority**: the shell (TASK-97) and the Inbox (TASK-98) need it first.

**Independent Test**: render the pattern in the gallery and read its accessible name.

**Acceptance Scenarios**:

1. **Given** a label, a number and a description of what is counted, **When** the count renders,
   **Then** the visible text is the label and the number, and the accessible name is the label
   plus the description.
2. **Given** a count of zero, **Then** the number is still shown as text, not hidden, unless the
   caller chooses to omit it.

---

### User Story 4 - The built Backup flags stop sharing icons (Priority: P2)

On the Backups pages and later in the matrix, a Backup flag no longer shows the same icon as a
failed Verification or Restore proof pill on a different hue.

**Independent Test**: the token check's rule 5 passes on the built table; the Backups page and
gallery show the new icons.

**Acceptance Scenarios**:

1. **Given** the Backup flag `verification failed`, **Then** its icon is `FileX`.
2. **Given** the operator's answer to Q5 (all four changes, 2026-12-11), **Then** `restore
   failed` is `ShieldX`, `unproven` is `ShieldQuestion` and `size drop` is `TrendingDown`.
3. **Given** any of the changed icons at the compact pill size (14 px), **Then** it is legible in
   both themes (judged on the gallery screenshot).

### Edge Cases

- A view set names a family with no states on the solid rung: nothing to compare, passes.
- Two families in one view set share an icon on different rungs (e.g. one solid, one pale): not
  a rule 5 failure; rule 5 compares solid-rung states only.
- `expired` already exists as Plan `expired` on neutral pale: allowing the name on danger does
  not require it to be red, so it keeps passing.
- A Diff view with no hunks (an empty change): shows the file name line and the words "No
  changes".
- A very long line in the Diff view: it scrolls horizontally inside the view, never wraps the
  gutter.

## Requirements _(mandatory)_

### Functional Requirements

- **FR-001**: The reserved danger-hue list MUST include `expired` and `down` beside `failed`,
  `refused`, `invalid`, `unsupported` and `offline`. The rule stays one-directional: a listed
  name is allowed on danger, not required to be.
- **FR-002**: The token check MUST enforce a fifth state-table rule: within each declared view
  set, no two states on the solid rung from different families share an icon key unless they
  also share a hue. Its failure message MUST name the view, the icon and both states.
- **FR-003**: View sets MUST be declared as data beside the reserved hues, starting with
  **Inbox** (Plan, Incident, Backup flag, Expiry, Check, Run, Drift, Update) and **Coverage
  matrix** (Check, Verification, Backup flag, Restore proof, Expiry, Coverage, Drift). A family
  named in a view set and absent from the state table MUST be skipped.
- **FR-004**: Four built Backup flag icons MUST change (operator, Q5, 2026-12-11: "All four
  changes"): `verification-failed` → `FileX`, `restore-failed` → `ShieldX`, `unproven` →
  `ShieldQuestion`, `size-drop` → `TrendingDown`.
- **FR-005**: The icon key list MUST gain only the keys this feature uses. Keys the proposal
  lists for later families land with those families.
- **FR-006**: A Diff view component MUST exist in the shared UI package, taking a file name and
  hunks of context, added and removed lines, rendering per User Story 2, using no danger or warn
  token.
- **FR-007**: The two contrast pairs `--fg` on `--pill-neutral-bg` (gutter mark on a removed
  line) and `--fg` on `--pill-ok-bg` (added text) MUST be declared and pass in both themes.
- **FR-008**: A count-as-text component MUST exist in the shared UI package: label, number in
  the muted ink with tabular numerals, accessible name from a caller-provided description.
- **FR-009**: The design gallery MUST show the Diff view, the count-as-text pattern, and the
  Backup flag family with its new icons, in both themes.
- **FR-010**: The design-system README MUST document rule 4's new wording, rule 5 and view sets,
  the Diff view and count as text.
- **FR-011**: The built Backups pages MUST keep working, now drawing the changed icons, with no
  other visual change.

### Key Entities

- **State entry**: family, state, label, icon key, hue, rung (built).
- **View set**: a named list of families shown together on one screen; data for rule 5.
- **Diff**: a file name and an ordered list of hunks; a hunk is a header and lines; a line is
  context, added or removed, with its text.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: The token check passes on the built table and fails, with a message naming the
  rule, on each broken fixture: other names on danger, non-destructive states on warn, and a
  cross-family solid icon clash within a view set.
- **SC-002**: Every declared contrast pair, including the two new ones, passes its threshold in
  both themes.
- **SC-003**: The gallery shows each new pattern in both themes, and a screen reader hears
  "added:" or "removed:" before each changed line and the counted thing for each count.
- **SC-004**: The full test suite passes with the same or more tests than before, and the e2e
  walk of the Backups pages passes in CI.

## Assumptions

- Q5 is answered: the operator chose all four icon changes by decision card on 2026-12-11.
- The Diff view takes already-parsed hunks; parsing unified diff text is the caller's job
  (TASK-86, TASK-95 decide their inputs).
- No new colour token is needed; the removed line's fill differs little from a context line
  (1.19:1 light, 1.25:1 dark), accepted because mark, strike-through and hidden word carry the
  difference (additions proposal §4.4).
- Lucide provides `FileX`, `ShieldX`, `ShieldQuestion` and `TrendingDown` in the installed
  version; if not, the plan names the nearest available icon and asks.
