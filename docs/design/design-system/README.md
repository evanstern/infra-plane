# Design system: Signal

Signal is the visual language of the infra-plane web app. The operator chose it in design round 1
([decision record](../../decisions/task-9-design-direction.md)). The spec is
[specs/002-design-system](../../../specs/002-design-system/spec.md).

Signal has one thesis: state is legible from across the room.

- **Pills on a lightness ladder.** A pale pill marks a passive state. A mid pill marks a settled
  state. A solid pill marks a state that needs action or is in flight.
- **Warm colours are reserved.** Amber means destructive, and only destructive. Red means failure
  or refusal, and only that.
- **Shape carries meaning.** Every state pairs an icon with a label. An actor kind differs by
  shape. Nothing relies on hue alone.

The components live in `packages/ui` and the gallery and screens in `apps/web`.

## Files

| Path                                               | Role                                                                 |
| -------------------------------------------------- | -------------------------------------------------------------------- |
| `packages/ui/src/styles/tokens.css`                | Colour tokens per theme, and the Tailwind `@theme` mapping           |
| `apps/web/app/styles/fonts.css`                    | `@font-face` for Inter and Geist Mono                                |
| `packages/ui/src/styles/contrast-pairs.json`       | Every declared text and graphic pair, the rungs, the reserved hues   |
| `packages/ui/src/lib/states.ts`                    | The state table: single source of truth for status                   |
| `apps/web/app/lib/theme.ts`                        | Theme resolution, persistence and the pre-paint script               |
| `packages/ui/src/components/ds/`                   | The anchor components, including `ConversationRail`, `AnswerSources` |
| `packages/ui/src/components/ai/`                   | Chat patterns: Conversation, Message, Prompt Input (spec 029)        |
| `apps/web/app/routes/design.tsx`                   | The gallery, at `/design`                                            |
| `apps/web/public/fonts/`, `apps/web/public/brand/` | Self-hosted fonts and the brand SVGs                                 |
| `scripts/check-tokens.mjs`                         | The token check (scans `packages/ui/src` and `apps/web/app`)         |

## Tokens

Every colour is a CSS custom property in `tokens.css`. The file holds one hex-only block per theme:
`[data-theme="light"]` and `[data-theme="dark"]`. Both blocks define the same names.

Tailwind sees each token as a colour named after it. The token `--bg-panel` is `bg-bg-panel`. The
token `--fg-muted` is `text-fg-muted`. The token `--pill-ok-mid-bg` is `bg-pill-ok-mid-bg`.

| Group    | Tokens                                                                                                        | Use                                          |
| -------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Surfaces | `--bg`, `--bg-panel`, `--bg-sidebar`, `--bg-sunken`, `--bg-chip`, `--bg-hover`, `--bg-focus`, `--bg-selected` | Page, cards, side areas, logs and stale rows |
| Text     | `--fg`, `--fg-muted`, `--fg-accent`, `--fg-ok`, `--fg-danger`, `--fg-warn`, `--fg-disabled`                   | Body text and signal text                    |
| Icons    | `--ic-neutral`, `--ic-accent`, `--ic-ok`, `--ic-warn`, `--ic-danger`, `--ic-actor`                            | Graphics, at 3:1                             |
| Pills    | `--pill-<hue>-bg` and `--pill-<hue>-fg`, plus `--pill-<hue>-mid-*`                                            | Status pills                                 |
| Brand    | `--brand-1`, `--brand-2`                                                                                      | The two planes of the wordmark               |
| Lines    | `--border`, `--border-strong`, `--ring`                                                                       | Rules and the focus ring                     |

Theme-independent tokens (`--space-*`, `--row-h`, radii, the type scale, fonts) sit in `:root` and
`@theme`. The type scale is Signal's dense one: `text-sm` is 12px, `text-base` is 13px,
`text-md` is 14px.

Use a colour literal in `tokens.css` only. The token check fails on a literal anywhere else.

shadcn/ui components keep their stock class names. `packages/ui/src/styles/theme.css` maps the shadcn palette names
(`background`, `primary`, `muted`, and so on) onto Signal tokens.

## Themes

The theme is `light` or `dark`. The operator's choice is `system`, `light` or `dark`.

1. The root loader reads the `ip-theme` cookie and renders `data-theme` on `<html>`.
2. An inline script in `<head>` runs before paint. It reads `localStorage`, then the cookie,
   then the system preference, and sets `data-theme`.
3. The toggle in the app shell cycles the choice. An explicit choice persists in both places. The
   choice `system` clears them.

Tokens resolve from the nearest `data-theme` element. The gallery relies on this to show both
themes on one page.

## Status rungs

Each status pill sits on one of three rungs.

| Rung  | Meaning                             | Fill                                    |
| ----- | ----------------------------------- | --------------------------------------- |
| pale  | Passive, inactive, terminal-neutral | Light tint, dark text                   |
| mid   | Healthy or settled                  | Mid-tone in the hue, dark or light text |
| solid | Needs attention or in flight        | Saturated, white text                   |

The check enforces these gaps in both themes, across every hue pair:

- Adjacent rungs differ by at least 1.4:1 in luminance contrast.
- Pale and solid differ by at least 2.5:1.

Worst cases today: pale to mid 2.16:1 light and 1.58:1 dark; mid to solid 1.86:1 light and
1.84:1 dark; pale to solid 4.05:1 light and 2.93:1 dark. The mid rung and the dark solids come from
[`ladder.json`](ladder.json), derived by [`derive-ladder.py`](derive-ladder.py).

## State table

`lib/states.ts` holds the state entries. A status pill takes a family and a state, and reads its icon,
label, hue and rung from the table. The generated [token report](token-check-report.md) lists every
entry with its pill pair.

| Family        | States                                                           |
| ------------- | ---------------------------------------------------------------- |
| VM            | running, stopped, paused, unknown                                |
| Plan          | pending, approved, rejected, expired, invalid, applying, applied |
| Outcome       | succeeded, failed, unknown                                       |
| Audit outcome | allowed, refused                                                 |
| Step          | pending, running, succeeded, failed, skipped, unknown            |
| Citation      | supported, unsupported, checking, stale                          |
| Marker        | stale-data, destructive                                          |
| Node          | online, offline, unknown                                         |
| VM lock       | locked, unlocked                                                 |
| Agent key     | active, revoked                                                  |

The check enforces five rules on the table:

1. Each family uses at least two rungs.
2. No rung holds more than three states of one family.
3. States of one family that share a rung differ in icon.
4. The `warn` hue appears only on destructive entries. The `danger` hue appears only on the
   states `reservedHues.danger.states` lists: failed, refused, invalid, unsupported, offline,
   expired and down. The list is an allowance, not a requirement: a listed state may use another
   hue (Plan `expired` is neutral).
5. Within a view set, no two states on the solid rung from different families share an icon unless
   they also share a hue.

### View sets

A view set names the families one screen shows together, so rule 5 can compare their solid-rung
icons. View sets are data in `contrast-pairs.json`, under `viewSets`:

```json
{ "name": "Inbox", "families": ["Plan", "Incident", "Backup flag", "Expiry"] }
```

The set starts with Inbox and Coverage matrix. A family named in a set but absent from the state
table is skipped, so a set can list families before their cards land. A failure names the view, the
icon and both states: `state table rule 5: view Coverage matrix: Verification:failed (danger) and
Backup flag:verification-failed (action) share the solid rung and the icon CircleX:filled`. Fix it
by giving one state another icon, or by putting both on one hue. The rules live in
`packages/ui/src/lib/state-rules.mjs` and are unit-tested in `packages/ui/test/state-rules.test.ts`.

`StatusBadge` takes an optional `detail` prop. The pill then renders `label: detail`. Pass the raw lock
name as `detail`, for example `<StatusBadge family="VM lock" state="locked" detail="backup" />`. The
table stays closed because the lock name is never a state.

A value the table does not know renders as a neutral pill with the raw value as its label. A
development build logs a warning.

To add a state: add an entry to `states.ts`, add its pill pair to `contrast-pairs.json` if it uses
a new hue and rung, then run the token check.

## Components

All components are in `packages/ui/src/components/ds/`. Import them with `@infra-plane/ui/components/ds/<name>`.

| Component         | Use                                                                                                                                                                                                                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `StatusBadge`     | `<StatusBadge family="VM" state="running" />`. Add `stale={{ confirmedAt, nowMs }}` for stale data.                                                                                                                                                                                                                            |
| `StaleMarker`     | `<StaleMarker confirmedAt={iso} nowMs={now} />`. Shows "last confirmed 5m ago". Add `compact` for the icon only.                                                                                                                                                                                                               |
| `ActorTag`        | `<ActorTag kind="operator" name="demo-operator" />`. Kinds: operator (solid square, initial), agent (hexagon outline), anonymous (dashed circle). `toActorTag(apiActor)` maps an API actor.                                                                                                                                    |
| `PlanCard`        | `<PlanCard plan={plan} nowMs={now} onApprove={fn} onReject={fn} actions={node} />`. A destructive plan adds the amber band, the loss list and the guard.                                                                                                                                                                       |
| `ApproveGuard`    | Used by `PlanCard`. A destructive plan needs the acknowledgement checkbox before the amber approve button enables.                                                                                                                                                                                                             |
| `LogStream`       | `<LogStream lines={lines} running />`. Windowed. Follows the tail until the operator scrolls up.                                                                                                                                                                                                                               |
| `AuditRow`        | A table row for one audit entry. Add `broken` to highlight the first broken row.                                                                                                                                                                                                                                               |
| `IntegrityBanner` | `<IntegrityBanner result={verifyResult} />`. Its text is the whole message.                                                                                                                                                                                                                                                    |
| `CitationChip`    | An inline citation with a hover card that opens on hover and keyboard focus. No product screen uses it yet.                                                                                                                                                                                                                    |
| `Wordmark`        | The planes mark and "infra-plane". Size it with a font size.                                                                                                                                                                                                                                                                   |
| `DiffView`        | `<DiffView file={name} hunks={hunks} />`. A hunk is `{ header, lines }`; a line is `{ kind, text }` with kind context, added or removed. Removed lines carry a `\u2212` mark, strike-through and a hidden "removed:"; added lines a `+` and "added:" on the ok fill. No red or amber. The caller parses its source into hunks. |
| `CountText`       | `<CountText label="Inbox" count={8} describe={(n) => `${n} items need you`} />`. Count as text: the number in the muted ink with tabular numerals, no bubble. The accessible name is "Inbox, 8 items need you". Zero is shown.                                                                                                 |

Raw technical text (URNs, tool arguments, hashes, logs) takes the `mono` utility. It sets Geist
Mono with tabular and slashed-zero numerals.

### Approve guard behaviour

1. Step 1 is a checkbox: "I understand <target> loses <loss summary>". Space toggles it.
2. Step 2 is the amber "Approve rollback" button. It stays disabled until step 1 is done.
3. The `⌘↵` shortcut approves a non-destructive plan. It does nothing on a destructive plan.
4. The guard resets when the plan version, status, expiry or route changes.
5. Approve sends the plan version the operator saw.

The guard is friction in the UI. The gate stays the enforcement point.

## Brand assets

`apps/web/public/brand/` holds `wordmark.svg`, `wordmark-mono.svg`, `mark.svg` and `favicon.svg`.
The full-colour files follow the system theme through `prefers-color-scheme`. The monochrome file
takes `currentColor`. The SVG files hold the brand hex values; keep them in step with
`--brand-1` and `--brand-2`.

## Fonts

Inter and Geist Mono ship as variable woff2 files in `apps/web/public/fonts/` with their OFL-1.1
licence texts. The server serves `/fonts` and `/brand` from the client build. No font loads from a
third-party host. A fallback to `ui-sans-serif` and `ui-monospace` keeps the layout usable when a
file fails to load.

## Check the system

Run the token check from the repository root:

```sh
node scripts/check-tokens.mjs
```

It runs in `pnpm check` as `pnpm tokens`. It exits 1 on any failure and rewrites
[`token-check-report.md`](token-check-report.md). It fails when:

- A declared text pair is below 4.5:1, or a graphic pair is below 3:1, in either theme.
- A rung gap falls below its minimum in either theme.
- The state table breaks a rule, including rule 5 within a view set.
- An amber token appears in a file outside the allowlist in `contrast-pairs.json`.
- A colour literal appears outside `tokens.css`, or a `var()` names an undefined token.

When a component uses a new colour pair, add it to `contrast-pairs.json`. When a new file uses an
amber token, add the file to `reservedHues.warn.files`.

## Gallery

Sign in and open `/design`. The page renders every component and every state in both themes from
fixture data, and a greyscale strip of the state matrix. The Playwright spec `e2e/gallery.spec.ts`
screenshots it in both themes and asserts that no request leaves the app's origin.

Serve the round-1 reference mocks with `python3 -m http.server` from this directory. They stay
unchanged.

## Chat patterns

The Ask screen (spec 029, decision record `docs/decisions/task-36-chat-layout.md`) is built from
patterns in `packages/ui/src/components/ai/`, written to the AI Elements anatomy (Radix variant) and
styled only through the tokens above:

- `conversation.tsx`: the scroll area. It follows the stream only while the reader is at the bottom
  and shows a "Scroll to latest" button otherwise. It is a named region, not a live region.
- `message.tsx`: a speaker's turn.
- `prompt-input.tsx`: the form, the text box (Ctrl or Cmd+Enter submits) and the submit button.

`ds/conversation-rail.tsx` is the History rail (links are drawn by the caller, so the package does
not import the router) with its narrow-screen dialog; `ds/answer-sources.tsx` is the line under an
answer: the cited sources, and one pill per citation state with its count. The patterns take props
and children only. `ai` and `@ai-sdk/*` never enter `packages/ui` (`scripts/check-boundaries.mjs`).
`ds/tool-steps.tsx` is the steps line and the tool row (additions §4.10): a folded "N tool calls" disclosure that opens into rows (number, capability id, arguments, time, state pill, result summary), no effect mark on a read call. The gallery shows them in the "Chat patterns" and "Tool steps" sections.
