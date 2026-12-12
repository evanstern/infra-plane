# Signal: additions proposed by the product design

Task: TASK-96. Status: **proposal**, 2026-12-11. Nothing here is built. This document changes
no file under `packages/ui`: not `states.ts`, not the tokens, not a component. Each addition is
built by the roadmap card named beside it, in that card's own spec, and passes the token check
there.

It supports the product design spec, [`docs/design/product/SPEC.md`](../product/SPEC.md), and
rests on Signal as documented in [`README.md`](README.md): the state table in
`packages/ui/src/lib/states.ts`, the declared pairs in
`packages/ui/src/styles/contrast-pairs.json`, and the rules `scripts/check-tokens.mjs` enforces.
The additions are drawn in the confirmed mock-up,
[`docs/design/product/confirmed/index.html`](../product/confirmed/index.html), in its section
on design-system additions.

## Summary

| Addition                                                                 | Kind                  | New tokens                 | Card             |
| ------------------------------------------------------------------------ | --------------------- | -------------------------- | ---------------- |
| Seven state families, 25 states                                          | State table           | None                       | See §1           |
| `expired` and `down` allowed on the danger hue                           | Rule change           | None                       | TASK-101         |
| Solid states shown together do not share an icon                         | New rule              | None                       | TASK-101         |
| Four icon changes in the built Backup flag family                        | State table           | None                       | TASK-101         |
| Diff view                                                                | Component             | None; two pairs to declare | TASK-101         |
| Count as text                                                            | Pattern               | None                       | TASK-101         |
| Shell: entity header, entity tabs, estate tree                           | Components            | None                       | TASK-97          |
| Command bar                                                              | Component             | None                       | TASK-100         |
| Inbox item, rank heading, evidence view                                  | Components            | None                       | TASK-98          |
| Coverage cell                                                            | Component             | None                       | TASK-46          |
| Blast radius list                                                        | Component             | None                       | TASK-47          |
| Timeline row and incident group                                          | Components            | None                       | TASK-69, TASK-70 |
| Assistant panel, context bar, "Now looking at" card                      | Components            | None                       | TASK-99          |
| Suggestion chip, effect marks, context chip                              | Components            | None                       | TASK-94          |
| Tool row and the steps line                                              | Component             | None                       | TASK-91, TASK-92 |
| Confirmation and its settled line                                        | Component             | None                       | TASK-93          |
| Display blocks, phase 1 and phase 2                                      | Components            | None in phase 1            | TASK-92, TASK-95 |
| Three chart tokens                                                       | Tokens (aliases)      | Three names, no new colour | TASK-95          |
| Engine and Capability families, adapter tag, engine icon, stacking table | State table, patterns | None                       | TASK-136 (§5a)   |

No colour is added to Signal. Every new piece uses tokens that exist. The only new token names
are three chart aliases.

## 1. State families

### 1.1 The rules each family is checked against

The token check enforces four rules on the state table. The fourth is the reserved-hue rule.

1. Each family uses at least two rungs.
2. No rung holds more than three states of one family.
3. States of one family that share a rung differ in icon.
4. The `warn` hue appears only on destructive entries. The `danger` hue appears only on states
   named in `reservedHues.danger.states`, which today are `failed`, `refused`, `invalid`,
   `unsupported` and `offline`.

Every proposed state reuses a pill pair that is already declared (ok mid, info mid, action
solid, danger solid, neutral pale, stale pale), so the rung-gap check is unaffected.

### 1.2 Proposed families

Icons are Lucide names. `HalfCircle`, `Hourglass`, `Ban` and the `Circle…` drawings are already
icon keys; the rest are new keys (§1.4).

| Family   | State            | Label          | Icon                 | Hue     | Rung  | Card    |
| -------- | ---------------- | -------------- | -------------------- | ------- | ----- | ------- |
| Expiry   | `valid`          | valid          | `Circle:filled`      | ok      | mid   | TASK-41 |
| Expiry   | `expiring`       | expiring       | `Hourglass`          | action  | solid | TASK-41 |
| Expiry   | `expired`        | expired        | `CircleX:filled`     | danger  | solid | TASK-41 |
| Drift    | `in-sync`        | in sync        | `Equal`              | ok      | mid   | TASK-48 |
| Drift    | `drifted`        | drifted        | `GitCompare`         | action  | solid | TASK-48 |
| Drift    | `unchecked`      | unchecked      | `EyeOff`             | neutral | pale  | TASK-48 |
| Check    | `up`             | up             | `Circle:filled`      | ok      | mid   | TASK-98 |
| Check    | `down`           | down           | `CircleX:filled`     | danger  | solid | TASK-98 |
| Check    | `flapping`       | flapping       | `Activity`           | action  | solid | TASK-98 |
| Check    | `silent`         | silent         | `BellOff`            | stale   | pale  | TASK-98 |
| Incident | `open`           | open           | `Siren`              | action  | solid | TASK-70 |
| Incident | `acknowledged`   | acknowledged   | `UserCheck`          | info    | mid   | TASK-70 |
| Incident | `resolved`       | resolved       | `CircleCheck:ring`   | neutral | pale  | TASK-70 |
| Run      | `submitted`      | submitted      | `Send`               | neutral | pale  | TASK-54 |
| Run      | `working`        | working        | `HalfCircle`         | action  | solid | TASK-54 |
| Run      | `input-required` | input required | `Hand`               | action  | solid | TASK-54 |
| Run      | `completed`      | completed      | `CircleCheck:filled` | ok      | mid   | TASK-54 |
| Run      | `failed`         | failed         | `CircleX:filled`     | danger  | solid | TASK-54 |
| Run      | `canceled`       | canceled       | `Ban`                | neutral | pale  | TASK-54 |
| Update   | `available`      | available      | `ArrowUpCircle`      | info    | mid   | TASK-61 |
| Update   | `held`           | held           | `Pin`                | neutral | pale  | TASK-61 |
| Update   | `current`        | current        | `CircleCheck:ring`   | ok      | mid   | TASK-61 |
| Coverage | `covered`        | covered        | `CircleCheck:ring`   | ok      | mid   | TASK-46 |
| Coverage | `gap`            | gap            | `SquareX`            | action  | solid | TASK-46 |
| Coverage | `not-applicable` | not applicable | `CircleMinus`        | neutral | pale  | TASK-46 |

Notes on the table:

- **Check is carried by TASK-98**, not TASK-66, because the Inbox's "Sources reporting" list is
  its first user. TASK-66 then uses it for health checks without change.
- **Run** follows the A2A task states of ADR-0008.
- **Update `held`** was "pinned" in round 1. It was renamed because the matrix column
  "Image-pinned" means something else: the image tag is fixed, not that an update is being held
  back.
- **Coverage** was not in the round-1 brief. The matrix has columns with no family of their
  own (Documented, Image-pinned, Log-capped) and needs a yes, a no and a not-applicable.
- **Incident `acknowledged`** is drawn in the mock-ups with `HalfCircle`. This proposal changes
  it to `UserCheck`; see §1.5.

### 1.3 Check of each family against the rules

| Family   | Rule 1: rungs used | Rule 2: most on one rung | Rule 3: icons differ on a shared rung                              | Rule 4: reserved hues                      | Result            |
| -------- | ------------------ | ------------------------ | ------------------------------------------------------------------ | ------------------------------------------ | ----------------- |
| Expiry   | mid, solid         | 2 on solid               | `Hourglass`, `CircleX:filled`                                      | No amber. Red on `expired`                 | Passes after §1.6 |
| Drift    | pale, mid, solid   | 1                        | Nothing shared                                                     | No amber, no red                           | Passes            |
| Check    | pale, mid, solid   | 2 on solid               | `CircleX:filled`, `Activity`                                       | No amber. Red on `down`                    | Passes after §1.6 |
| Incident | pale, mid, solid   | 1                        | Nothing shared                                                     | No amber, no red                           | Passes            |
| Run      | pale, mid, solid   | 3 on solid (the limit)   | Solid: `HalfCircle`, `Hand`, `CircleX:filled`. Pale: `Send`, `Ban` | No amber. Red on `failed`, already allowed | Passes            |
| Update   | pale, mid          | 2 on mid                 | `ArrowUpCircle`, `CircleCheck:ring`                                | No amber, no red                           | Passes            |
| Coverage | pale, mid, solid   | 1                        | Nothing shared                                                     | No amber, no red                           | Passes            |

Run is at the limit of rule 2 on the solid rung. A further in-flight or needs-action Run state
would break it; the A2A vocabulary has none that the UI needs.

A gap, a drifted file, an expiring certificate and a flapping check are needs-action states and
use the action hue on the solid rung. None is a failure, so none is red.

### 1.4 New icon keys

`IconKey` in `states.ts` gains: `Equal`, `GitCompare`, `EyeOff`, `Activity`, `BellOff`, `Siren`,
`UserCheck`, `Send`, `Hand`, `ArrowUpCircle`, `Pin`, `SquareX`, `CircleMinus`; and, if §1.5's
changes to the built flags are accepted, `FileX`, `ShieldX`, `ShieldQuestion` and
`TrendingDown`. All are Lucide icons. Each lands with the first family that uses it.

Every icon must read at 14 px, the size of a compact pill. Round 2 replaced `SquareDashed` with
`SquareX` for Coverage `gap` because the dashed square did not.

### 1.5 Icon collisions

The rounds found three kinds of shared icon. Rule 3 covers only one family at a time, so the
check does not see them.

**The proposed rule (a fifth state-table rule, TASK-101).** States on the solid rung that one
view shows together do not share an icon, unless they also share a hue. Two solid states with
the same icon and the same hue are the same message in two families (a red cross is "failed"
whether it is a step, a run or a verification), and that is consistency, not a collision.

The check needs to know which families a view shows together. Proposed: a `viewSets` list
beside the reserved hues in `contrast-pairs.json`, starting with the two views that mix the
most families:

- Inbox: Plan, Incident, Backup flag, Expiry, Check, Run, Drift, Update.
- Coverage matrix: Check, Verification, Backup flag, Restore proof, Expiry, Coverage, Drift.

**Resolution of each collision found.**

| Icon               | Shared by                                                                                                                                                     | Verdict                                                                                                                                                                                                                                                                                      |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CircleDashed`     | Plan `pending` (action solid); round 1 also put Backup missing, Coverage gap, Drift unchecked and Run submitted on it                                         | **Resolved in round 2.** Plan `pending` keeps it. Coverage `gap` is `SquareX`, Drift `unchecked` is `EyeOff`, Run `submitted` is `Send`. Backup missing no longer exists: the built `no backup` flag covers it. Step `pending` and Verification `pending` keep it; both are pale and passive |
| `CircleX:filled`   | Backup flag `verification failed` (action solid) and every `failed` state (danger solid), including Verification `failed` in the same row of the Backups page | **Change the flag** to `FileX`. The flag and the verification pill sit side by side; one icon on two hues says two things. This is the one change the new rule requires                                                                                                                      |
| `Ban`              | Backup flag `restore failed` (action solid); Audit outcome `refused` (danger solid); Agent key `revoked`; Run `canceled`                                      | **Change the flag** to `ShieldX`. `Ban` means stopped by a person or a policy everywhere else. Recommended, not required by the rule                                                                                                                                                         |
| `CircleHelp`       | Backup flag `unproven` (violet pale); every `unknown` and `unverified` state (dashed)                                                                         | **Change the flag** to `ShieldQuestion`. `CircleHelp` with a dashed outline means the value is not known; `unproven` is a known fact. Recommended                                                                                                                                            |
| `HalfCircle`       | Backup flag `size drop` (info mid); Plan `approved` (info mid); Step `running` and Run `working` (action solid); round-1 Incident `acknowledged` (info mid)   | **Change `size drop`** to `TrendingDown`, and **propose Incident `acknowledged` as `UserCheck`**. `HalfCircle` then means "part-way through" only: approved and not yet applied, running, working                                                                                            |
| `History`          | Backup flag `proof stale`; Marker `stale-data`. Same hue, same rung                                                                                           | **Keep.** Both say the fact is older than its limit                                                                                                                                                                                                                                          |
| `Clock`            | Backup flag `overdue` (info mid); Citation `stale` (stale pale)                                                                                               | **Keep.** They do not meet in one view, and both are about lateness                                                                                                                                                                                                                          |
| `Hourglass`        | Expiry `expiring` (action solid); Plan `expired` (neutral pale)                                                                                               | **Keep.** Different rungs; both are about time running out. A pending plan in the Inbox shows the dashed circle, not the hourglass                                                                                                                                                           |
| `Circle:filled`    | Expiry `valid`, Check `up`, VM `running`, Node `online`. Same hue, same rung                                                                                  | **Keep.** All say "fine and present". In the matrix the column heading says which                                                                                                                                                                                                            |
| `CircleCheck:ring` | Coverage `covered`, Update `current`, Verification `verified`, Audit outcome `allowed` (ok mid); Incident `resolved` (neutral pale)                           | **Keep.** A ring tick is "checked and fine"; resolved is the same tick, gone quiet                                                                                                                                                                                                           |

The four changes to the built Backup flag family alter built screens and the gallery
screenshots, so they are the operator's call (SPEC open question Q5). Until it is made, the
built icons stand and the pages use the family exactly as built. If only the required change is
accepted, the rule still passes.

### 1.6 Rule change: `expired` and `down` on the danger hue

`reservedHues.danger.states` in `contrast-pairs.json` grows from
`failed, refused, invalid, unsupported, offline` to include **`expired`** and **`down`**.

- Why they qualify: red means failure or refusal, and only that. An expired certificate has
  failed; a check that is down is reporting a failure. `expiring` and `flapping` have not, and
  stay on the action hue.
- The check works by state name, in one direction: a state on the danger hue must be on the
  list. It does not require a listed name to be red. So Plan `expired`, which is neutral pale
  as built (a plan that ran out of time is not a failure), stays as it is and still passes.
- The README's wording of rule 4 changes with it.
- Carried by TASK-101, so that TASK-41 and TASK-98 do not each edit the allowlist.

No change to the `warn` rule. Amber appears nowhere in this proposal outside the built plan
card and approve guard, which the plan block reuses.

## 2. The built backup families

Backup proof is built (spec 030). The families **Verification**, **Restore proof** and
**Backup flag** are used as they are, with their icons and rungs. Round 1 proposed a Backup and
a Proof age family, a Sparkline and an Age meter; all four are dropped. The built `size-trend`
replaces the Sparkline.

### 2.1 How the product uses them

| Where                          | Shows                                                                                                                                                                                       |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Matrix, Backed up              | The worst of the subject's flags among `no backup`, `verification failed`, `overdue`, `size drop`, in the order the server sorts by. With none, the Verification state of the newest backup |
| Matrix, Restore-tested         | The worst of the subject's flags among `restore failed`, `unproven`, `proof stale`. With none, Restore proof `passed`                                                                       |
| Inbox items about backups      | The flag's pill and the built label ("no backup", "verification failed", "proof stale")                                                                                                     |
| Backups report and Backups tab | The built pages, unchanged, inside the new shell                                                                                                                                            |

### 2.2 Rungs and inbox rank

The built rungs sit awkwardly beside the Inbox in three places.

| Flag                                    | Built pill   | In the Inbox | The awkwardness                                                                                                                           |
| --------------------------------------- | ------------ | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `proof stale`                           | stale, pale  | This week    | A pale pill marks a passive state, yet this one is an item with an action                                                                 |
| `unproven`                              | violet, pale | This week    | The same                                                                                                                                  |
| `overdue`                               | info, mid    | This week    | Mid marks a settled state; an overdue backup is not settled                                                                               |
| `size drop`                             | info, mid    | This week    | The same                                                                                                                                  |
| `no backup`                             | action solid | This week    | Fits: needs action                                                                                                                        |
| `verification failed`, `restore failed` | action solid | Cannot wait  | Fit: need action. They are blue, not red, because the flag says "act", and the red is on the Verification or Restore proof pill beside it |

In the matrix this shows as a stale proof being a quiet grey-blue cell beside loud blue gaps.

What this proposal does about it:

- **Rank is not carried by the rung.** The Inbox's groups are headings in words (SPEC §6.3). A
  pale pill under "This week" is honest: the state is stale, and the heading says when to act.
- **The built rungs are not changed here.** Promoting `proof stale`, `unproven`, `overdue` and
  `size drop` to the solid rung would put seven Backup flag states on solid and break rule 2
  (three at most). Doing it would mean splitting the family (for example into backup flags and
  proof flags) or relaxing the rule.
- That choice is the operator's (SPEC open question Q4), to be settled in TASK-98's spec, where
  the flags first appear as inbox items.

## 3. Tokens

### 3.1 Chart tokens

Three names, each an alias of an existing value. No colour is added. Carried by TASK-95, which
builds the chart block; the built `size-trend` can adopt them in the same change.

| Token               | Alias of       | Use                                                                                                       | On `--bg-panel` (light, dark) | On `--bg-sunken` (light, dark) |
| ------------------- | -------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------- | ------------------------------ |
| `--chart-1`         | `--ic-accent`  | The first series, its forecast (the same line, dashed) and its last-value dot                             | 6.23:1, 5.92:1                | 5.76:1, 6.19:1                 |
| `--chart-2`         | `--fg`         | A second series, in full ink. It always has a different dash as well, so hue is never the only difference | 17.41:1, 14.78:1              | 16.11:1, 15.45:1               |
| `--chart-threshold` | `--ic-neutral` | A limit or quota line. Neutral: crossing it is said in text and by a state pill, not by colour            | 4.61:1, 5.96:1                | 4.27:1, 6.23:1                 |

Every figure clears the 3:1 a graphic needs. They were computed for this proposal from the
hex values in `tokens.css` with the WCAG formula; the token check confirms them when the pairs
are declared.

- The theme blocks in `tokens.css` are hex-only, so the aliases belong where the file already
  maps names with `var()`, not in the theme blocks.
- Pairs to declare as graphic in `contrast-pairs.json`: each chart token on `--bg-panel` and on
  `--bg-sunken`.
- A chart has at most two series and one threshold. Each line is labelled at its end; there is
  no legend to match by colour. The last value is printed as text. The data is available as a
  table behind a disclosure.
- A chart never uses the ok, danger or warn hues for a series. "Over the limit" is a sentence
  and a pill.

### 3.2 No other tokens

The Diff view needs none (§4.4). The panel, the tree, the tabs and the inbox use the surface,
text, line and pill tokens that exist.

## 4. Components and patterns

Anatomy only, with the tokens each uses. Components live in `packages/ui/src/components/ds/`
and take props and children only; chat pieces in `components/ai/`, which must stay free of
`ai` and `@ai-sdk/*` imports. Each new component gets a gallery section in both themes.

### 4.1 Shell (TASK-97)

**Entity header.**

- Anatomy: breadcrumb (realm / node / VM / stack, each a link); kind icon; name in mono; the
  entity's top pills (`StatusBadge`); actions at the right. An action that proposes a change
  carries the "makes a plan" mark. Where the tree is hidden, a Tree button sits before the
  breadcrumb.
- Tokens: `--bg`, `--fg`, `--fg-muted` (breadcrumb), `--fg-accent` (links), `--ic-neutral`
  (kind icon), `--border`.

**Entity tabs and their narrow menu.**

- Anatomy: a tab list; each tab a label and an optional compact flag pill. The selected tab has
  a 2 px underline and full ink. Below 700 px the list is replaced by a menu button, "Section:
  <current tab>", opening a menu of radio items, each with its flag.
- Behaviour: roving focus, arrow keys, Home and End; the tab is part of the address.
- Tokens: `--fg-muted` (unselected), `--fg` (selected), `--ic-accent` (underline; a graphic, 3:1
  on `--bg`: 5.71:1 light, 6.32:1 dark), `--bg-hover`, `--ring`; the menu uses `--bg-panel`,
  `--border`, `--bg-selected`.

**Estate tree.**

- Anatomy: a tree of rows. A row: a disclosure chevron when it has children, kind icon, name in
  mono, and at the right the top flag as a compact pill. Shares in their own group. As a drawer
  it has a heading and a close button.
- Tokens: `--bg-sidebar`, `--fg`, `--fg-muted`, `--bg-hover`, `--bg-selected` (current),
  `--ic-neutral`, `--border`, `--ring`. All text pairs on `--bg-sidebar` and `--bg-selected`
  are declared.

**Count as text (TASK-101).**

- A count is plain text beside its label in `--fg-muted`, with tabular numerals: "Inbox 8". The
  accessible name says what is counted. No bubble on the action hue: a bare number on action
  solid is a state with no icon and no label, which Signal does not allow.

### 4.2 Command bar (TASK-100)

- Anatomy: the header field (placeholder "Go to, run or ask", a `kbd` hint); opened, a dialog
  with the input, an optional scope chip, and results under three group headings: Go to, Run,
  Ask. A result: kind icon, name in mono, a muted second line, and for Run the "makes a plan"
  mark.
- Behaviour: a combobox with a listbox; arrow keys, Enter, Escape. It shows no answers.
- Tokens: `--bg-input`, `--bg-panel`, `--fg`, `--fg-muted`, `--bg-kbd`, `--bg-focus` (active
  result), `--bg-chip` (scope chip), `--border`, `--ring`, `--shadow-pop`.

### 4.3 Inbox (TASK-98)

**Rank heading.** A heading in `--fg` with its count as text, on `--bg-sunken` (the declared
group-header pair). No hue.

**Inbox item.**

- Anatomy: the state pill; the title; the entity in mono; "since" with its word (waiting,
  firing, left); the next action as a quiet link. When the assistant has grouped items, a group
  row holds a name, "3 items", a one-line reason, and its members, each keeping its rank as a
  tag.
- States: default, hovered, focused, selected, snoozed (in the "Show" list, with its end time).
- Tokens: `--bg-panel`, `--bg-hover`, `--bg-focus`, `--bg-selected`, `--fg`, `--fg-muted`,
  `--fg-accent`, `--border`, `--bg-chip` (rank tag).

**Evidence view.**

- Anatomy: header (title, pill, entity link, since); the primary action and at most one
  secondary; evidence rows, each a fact with its source in mono and its age, and a
  `StaleMarker` when the fact is past its limit; an optional body (chart, Diff view, timeline
  group); an optional note; links; Snooze, Dismiss and "Ask about this".
- The snooze and dismiss forms: a reason field, an end time for snooze, Confirm and Cancel.
- Tokens: `--bg-panel`, `--fg`, `--fg-muted`, `--border`, `--bg-primary` with `--fg-on-primary`
  (primary action), `--bg-button` (secondary), `--bg-input`.

**Quiet panel and sources reporting.** Rows of a pill with a count (`StatusBadge` with
`detail`), a sentence and a link. Existing tokens only.

### 4.4 Diff view (TASK-101)

Used by the plan page (TASK-86), the drift evidence (TASK-48, TASK-60), the routes and DNS
preview (TASK-62) and the `diff` block (TASK-95).

- Anatomy: a file name line; hunk headers; lines in mono with a one-character gutter. An added
  line has a `+` gutter mark. A removed line has a `−` gutter mark and its text struck through.
  Each changed line also carries a visually hidden word, "added:" or "removed:".
- **Not red, not amber.** A removal is not a failure and a diff is not destructive. A
  destructive plan keeps its amber band on the plan card; the diff adds no colour.

Measured in round 2 and recomputed for this proposal from `tokens.css`:

| Pair                                                                            | Light   | Dark    | Needs       | Declared today |
| ------------------------------------------------------------------------------- | ------- | ------- | ----------- | -------------- |
| Removed text on its line: `--pill-neutral-fg` on `--pill-neutral-bg`            | 8.57:1  | 9.39:1  | 4.5:1, text | Yes            |
| Gutter mark on a removed line: `--fg` on `--pill-neutral-bg`                    | 14.60:1 | 11.83:1 | 4.5:1, text | No: add        |
| Added text on its line: `--fg` on `--pill-ok-bg`                                | 14.73:1 | 12.08:1 | 4.5:1, text | No: add        |
| Context text: `--fg` on `--bg-panel`                                            | 17.41:1 | 14.78:1 | 4.5:1, text | Yes            |
| Removed line's fill against a context line: `--pill-neutral-bg` on `--bg-panel` | 1.19:1  | 1.25:1  | No rule     | Not a pair     |

- Round 1 put the removed line on `--bg-sunken` with `--fg-muted` text; its fill differed from
  a context line by 1.08:1 in light and 1.05:1 in dark, and it was hard to tell apart.
- The fill still differs little (1.19:1 and 1.25:1). That is accepted: the strike-through, the
  gutter mark in full ink and the hidden word carry the difference, so the fill is not the only
  signal. A stronger fill would need a new token, and none is proposed.

### 4.5 Coverage cell (TASK-46)

- Anatomy: one compact Signal pill, the icon only, centred in the cell; the label is in the
  accessible name and a tooltip ("Backed up: no backup"). The cell is a link. A highlighted
  cell (a `ui.highlight` intent) gains a 2 px outline.
- Tokens: the state's pill pair; `--ring` for focus and for the highlight outline (declared at
  3:1 on `--bg-panel`); `--bg-hover`.
- In the narrow gaps list the same states render as full pills with labels.

### 4.6 Blast radius list (TASK-47)

- Anatomy: a count, then rows of an entity (kind icon, name in mono), its relation ("routes
  to", "reads share") and one sentence on what happens to it. A last row can name what is not
  touched.
- Tokens: `--bg-panel`, `--fg`, `--fg-muted`, `--ic-neutral`, `--border`.

### 4.7 Timeline row and incident group (TASK-69, TASK-70)

- Row anatomy: time in mono with tabular numerals; `ActorTag`, followed by "via assistant" in
  `--fg-muted` when the assistant acted for the operator; kind icon; a one-line summary; the
  entity in mono; a link.
- Incident group: a row with the Incident pill, the title, a count of events and a disclosure;
  expanded, its rows are indented under a rule.
- Tokens: `--fg`, `--fg-muted`, `--ic-neutral`, `--ic-actor`, `--border`, `--bg-hover`,
  `--bg-sunken` (group header).

### 4.8 Assistant panel (TASK-99)

**Panel.**

- Anatomy, top to bottom: header (title, New conversation, Open in Ask, the docked or overlay
  toggle as a button labelled "Docked" or "Overlay", Close); the context bar; the conversation
  (the built `Conversation` and `Message`); the suggestion slot; the prompt (`PromptInput`),
  with a context chip only for a selection.
- Suggestion slot: one slot of fixed height above the prompt, present once the conversation has
  a turn. At the end of the conversation it holds the view's suggestion chips as one row that
  scrolls sideways; scrolled up, it holds a "Jump to the end" button. It is left out while the
  "Now looking at" card is the last item and in view.
- Docked: a column with a left border. Overlay: the same column with `--shadow-pop` and no
  scrim. Under 1000 px the column lies over the page in either mode and the toggle is hidden.
  Narrow: a full-height sheet; minimised, a bar above the tab bar with the view's name, a
  one-line status and "Undo" after a view action.
- Tokens: `--bg-panel`, `--border`, `--shadow-pop`, `--fg`, `--fg-muted`, `--ring`.

**Context bar.**

- Anatomy: one line, pinned between the header and the conversation: a view icon, the view's
  name, the tool count ("14 tools"), a chevron. The whole line is one disclosure button.
  Expanded, it shows "Tools here": a "This view puts first" list and a "Base set" list, each
  row a capability id in mono and its effect mark, with plan kinds listed on `plan_change`;
  then the profile id and the context sent; then, as its last line, a "Leave this view out"
  link.
- The expanded list is at most `min(240px, 32vh)` tall and scrolls inside itself. Escape
  collapses it.
- When the view changes, the text changes in place and the line flashes once on
  `--bg-selected`, only where motion is not reduced. A polite live region says "Now looking at
  <view>. <n> tools here."
- Tokens, as the mock-up draws it: `--bg` (the line), `--bg-panel` (the expanded list), `--fg`,
  `--fg-muted`, `--bg-selected` (the flash), `--border`, `--border-strong` (the bottom rule
  while expanded), `--ring`.

**"Now looking at" card.**

- Anatomy: a quiet block in the conversation, not a message from either speaker: a heading
  line with the view's icon, the label "Now looking at" and the view's name, then the view's
  suggestion chips. It is the last item of the conversation while the current view differs
  from the view of the last turn. There is at most one.
- Once a turn follows it, it is replaced in the history by a one-line marker, "Now looking at:
  <view>", centred between two rules.
- A new conversation's empty state is not this card but a "Here I can" card: that heading and
  the view's suggestion chips.
- As the mock-up draws it, the card has a 1 px outline and the page background, with a rule
  under its heading line; it has no band and no header strip, so it does not read as a plan
  card.
- Tokens: `--fg-muted` (label), `--fg` (view name), `--ic-accent` (the view icon),
  `--border-strong` (the outline, and the marker's rules), `--border` (the rule under the
  heading), `--bg`.

### 4.9 Suggestion chip, effect marks, context chip (TASK-94)

**Effect marks.** A small text tag with an icon, beside a suggestion, a "Tools here" row or a
tool row. `read` has no mark. The others: "this view", "asks first", "makes a plan", and
"starts a run" (not yet a class; SPEC open question Q1).

- All four marks are neutral: `--bg-chip` with `--fg-muted` text (5.97:1 light, 6.22:1 dark;
  the pair is not declared today and must be added). They are told apart by their words and
  icons. A mark is not a state, so it takes no state hue, and "makes a plan" is not amber: a
  plan is not destructive by being a plan.

**Suggestion chip.** A button: the prompt text, then its effect mark. In the row above the
prompt it is a pill on one line that does not wrap. Tokens: `--bg-button`, `--fg`, `--border`,
`--bg-hover`, `--ring`.

**Context chip.** In the prompt field, for a selection only; the view is named by the context
bar. An icon, a label ("item: Disk pressure on vm-example-03") and a remove button named
"Remove <label> from the context". When the view has been left out, the field holds the
fallback chip instead: "whole realm, not this view", with a dashed outline and a button that
sends the view again. Tokens: `--bg-chip`, `--fg`, `--border`, `--pill-border` (dashed
outline).

### 4.10 Tool row and the steps line (TASK-91, TASK-92)

- Steps line: one line under a turn, "3 tool calls", a disclosure.
- Tool row anatomy: number; effect mark; capability id in mono; arguments in mono, truncated
  with the full text on expand; duration; a one-line result summary; a "Raw result" disclosure
  holding JSON in a sunken well. A `change` row ends in a link to its plan; a `record` row says
  it waits for confirmation.
- This is round 1's "tool-call row", renamed. The run page (TASK-56) uses the same row.
- Tokens: `--bg-sunken`, `--fg`, `--fg-muted`, `--fg-code-str` (declared on `--bg-sunken`),
  `--border`.

### 4.11 Confirmation (TASK-93)

- Anatomy: one bold question saying what will be written, with the "asks first" mark; the
  records as plain rows, each with its pill and id; one line that nothing outside infra-plane
  changes; then, on one line, a reason field labelled "Reason, kept in the audit log", Confirm
  and Cancel; and a line of text saying why Confirm is disabled.
- **It must not look like a plan.** It is a compact inline block with no border, no fill and no
  band, on the conversation's own background; it reads as part of the answer. As the mock-up
  draws it, Confirm is the primary button (`--bg-primary`): with no frame, the button and the
  "asks first" mark are what make the block noticed. An earlier draft of this proposal gave it
  a 2 px left rule and a secondary Confirm.
- Settled line: `ActorTag` for the operator, "via assistant", what was written, and an inline
  "Undo" link while it can be undone. Cancelled: "Cancelled. Nothing was written."
- Tokens: `--border-strong` (the reason field), `--fg`, `--fg-muted`, `--bg-input`,
  `--bg-primary` with `--fg-on-primary`, `--bg-button` (Cancel), `--bg-disabled` with
  `--fg-disabled`, `--fg-accent` (Undo), `--ic-ok` (the settled line's icon).

### 4.12 Display blocks (TASK-92, TASK-95)

Every block shares one frame: a kind label and caption; the body; a cap line when the result
was cut; a one-sentence reading; the source as a `CitationChip`; "Open full size". The frame is
a plain bordered region on `--bg-panel`; only the `plan` block is a card.

| Block     | Built from                               | Body                                                                                                                                                              | Tokens beyond the frame                                | Card    |
| --------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ------- |
| `table`   | shadcn Table                             | Typed columns; numbers right-aligned in mono; states as pills; 200 rows                                                                                           | `--bg-sunken` (header row)                             | TASK-92 |
| `entity`  | `StatusBadge`                            | Kind icon, name, placement, top pills, a few facts; two side by side stack to one column                                                                          | None                                                   | TASK-92 |
| `log`     | `LogStream`                              | The built log well; 500 lines; follows a live task                                                                                                                | As built                                               | TASK-92 |
| `plan`    | `PlanCard`, `ApproveGuard`               | The plan card in one column; the raw change collapsed, showing its first lines; Approve enabled once it has been opened; no approve control on a destructive plan | As built, including the amber band                     | TASK-93 |
| `steps`   | Tool rows                                | §4.10                                                                                                                                                             | §4.10                                                  | TASK-92 |
| `chart`   | shadcn Chart, `size-trend`               | Up to two series and a threshold; end labels; last value as text; data table behind a disclosure                                                                  | The chart tokens (§3.1)                                | TASK-95 |
| `diff`    | Diff view                                | §4.4                                                                                                                                                              | §4.4                                                   | TASK-95 |
| `diagram` | A structured graph with automatic layout | Nodes are entities with their state as a pill; edges carry a relation label; also listed as text                                                                  | `--border-strong` (edges), `--ic-neutral` (arrowheads) | TASK-95 |
| `stat`    | Plain layout                             | Up to four numbers, each with a label; large figures in `--fg`, never in a state hue                                                                              | None                                                   | TASK-95 |

- The cap line: "Showing 200 of 1,240 rows. Open the full page with this filter." in
  `--fg-muted`, with the link in `--fg-accent`.
- Phase 3's `timeline` block is designed with TASK-69.
- New files that render the plan block use amber tokens through `PlanCard`; if a new file
  names an amber token itself, it must be added to `reservedHues.warn.files`.

## 5. What each card carries

| Card     | Carries                                                                                                                                                                                                         |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TASK-101 | The danger allowlist change; the shared-icon rule and `viewSets`; the icon changes to built flags (if accepted); the Diff view and its two pairs; count as text; README and gallery entries for shared patterns |
| TASK-97  | Entity header, entity tabs and the narrow menu, estate tree                                                                                                                                                     |
| TASK-98  | Rank heading, inbox item, evidence view, Quiet panel; the Check family                                                                                                                                          |
| TASK-100 | Command bar                                                                                                                                                                                                     |
| TASK-99  | Assistant panel, context bar, "Now looking at" card, the narrow sheet and its bar                                                                                                                               |
| TASK-94  | Suggestion chip, effect marks and their pair, context chip, the view action line                                                                                                                                |
| TASK-91  | Steps line; citation card fields for a tool result                                                                                                                                                              |
| TASK-92  | Block frame; `table`, `entity`, `log`, `steps`; tool row                                                                                                                                                        |
| TASK-93  | Confirmation and settled line; the `plan` block                                                                                                                                                                 |
| TASK-95  | `chart`, `diff`, `diagram`, `stat`; the three chart tokens and their pairs                                                                                                                                      |
| TASK-46  | Coverage family; coverage cell; the gaps list                                                                                                                                                                   |
| TASK-47  | Blast radius list                                                                                                                                                                                               |
| TASK-41  | Expiry family                                                                                                                                                                                                   |
| TASK-48  | Drift family (TASK-60 uses it)                                                                                                                                                                                  |
| TASK-61  | Update family                                                                                                                                                                                                   |
| TASK-54  | Run family (TASK-56 uses it and the tool row)                                                                                                                                                                   |
| TASK-69  | Timeline row                                                                                                                                                                                                    |
| TASK-70  | Incident family; incident group                                                                                                                                                                                 |

Cards that will need a family this proposal does not define, and should propose it in their own
spec against the same rules: TASK-42 (host hygiene), TASK-44 (secret rotation), TASK-51
(provenance of a sentence), TASK-79 (adoption of a found device).

## 5a. Context engines (TASK-136, card CE-1)

Added before any screen is built, as spec 082 D13 requires. Every state reuses a pill pair that
is already declared (ok mid, info mid, action solid, neutral pale, unknown pale), so the
rung-gap check is unaffected.

### 5a.1 Engine family: the state of a context engine

Derived from infra-plane's own search calls, never stored (spec 082 D3). `unreachable` and `slow`
are the flags; `reachable` and `not-searched` are plain states.

| Family | State          | Label            | Icon            | Hue     | Rung  |
| ------ | -------------- | ---------------- | --------------- | ------- | ----- |
| Engine | `reachable`    | reachable        | `Circle:filled` | ok      | mid   |
| Engine | `slow`         | slow             | `Hourglass`     | info    | mid   |
| Engine | `unreachable`  | unreachable      | `CircleAlert`   | action  | solid |
| Engine | `not-searched` | not searched yet | `CircleDashed`  | neutral | pale  |

Rules: three rungs; at most two states on one rung (`reachable`, `slow` on mid); the two mid
states differ in icon; no amber and no red (`unreachable` is a state to act on, not a failure of
infra-plane, so it takes the action hue, as `Drift` `drifted` does).

### 5a.2 Capability family: what an adapter reports through `capabilities()`

| Family     | State          | Label        | Icon               | Hue     | Rung |
| ---------- | -------------- | ------------ | ------------------ | ------- | ---- |
| Capability | `reported`     | reported     | `CircleCheck:ring` | ok      | mid  |
| Capability | `in-part`      | in part      | `CircleMinus`      | info    | mid  |
| Capability | `not-reported` | not reported | `CircleDashed`     | neutral | pale |
| Capability | `unknown`      | unknown      | `CircleHelp`       | unknown | pale |

Rules: two rungs; two states on each; icons differ within a rung; no danger, no warn. None of
the four is a flag: a capability that is not reported is a fact about the adapter, not a fault.

### 5a.3 Adapter tag

A small neutral outline tag naming an adapter (`akashic`, `source-mcp`), in mono, same size as the
"personal" tag. It is a label, not a state, so it carries no icon and no hue; it uses the
existing `border` and `muted-foreground` tokens.

### 5a.4 Engine icon

Lucide `Library`. It is not used by another entity kind (node `Server`, VM `Monitor`, stack
`Container`, service `Boxes`, share `HardDrive`, group `Layers`, realm `Globe`). The tree row and
the entity header use it at the same sizes as the other kinds.

### 5a.5 Stacking table

Below 700 px a data table becomes stacked rows: one block per row, each cell on its own line with
its column label before it (SPEC §5.6). The table and the stack are two renderings of one data
set, switched by the `nav` breakpoint (`hidden nav:block` and `nav:hidden`), as the coverage
matrix's gaps list is. The first cell (the row's name) is the block's heading and carries no label.
The engine list is its first user; any later table may reuse the pattern.

### 5a.6 What the card carries

| Card     | Carries                                                                  |
| -------- | ------------------------------------------------------------------------ |
| TASK-136 | Engine and Capability families, adapter tag, engine icon, stacking table |

## 6. Not checked

- The token check was not run against any of this: nothing is in `states.ts` or
  `contrast-pairs.json` yet. The rule checks in §1.3 were done by hand against the rules as
  `scripts/check-tokens.mjs` implements them.
- The contrast figures were computed from the hex values in `tokens.css`; the five that round 2
  also measured agree with its figures.
- Whether each proposed Lucide icon reads at 14 px was judged in the mock-ups for the icons
  drawn there. `UserCheck`, `FileX`, `ShieldX`, `ShieldQuestion` and `TrendingDown` are
  proposed here and have not been drawn.
