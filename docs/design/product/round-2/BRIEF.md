# Product, design round 2: brief

Task: TASK-96. Round 1 ended with the operator's pick
([decision record](../../../decisions/task-96-product-ia.md)): **C, Estate, as the base, with B's
Inbox as the queue**, and a new idea to consider: the assistant as a right-side pop-out on any
page, with context and tools that fit the view.

## The question

Round 2 draws **one design**, the hybrid, and asks the operator to confirm it or change it. Two
things inside it are shown as switchable variants because they are the operator's call:

1. **Landing page**: the Inbox, or the coverage matrix. (Orchestrator's default: Inbox.)
2. **Assistant panel**: docked (it pushes the page and stays open while the operator navigates),
   or overlay (it floats over the page and closes on navigation). (Default: docked.)

Everything else below is the orchestrator's proposal, drawn so it can be judged.

## The hybrid

Start from round 1's option C (`../round-1/option-c.html` and its sources) and bring in option
B's inbox.

- **Header**: wordmark; the command bar field ("Go to, run or ask", Ctrl or Cmd+K); top bar links
  **Inbox** (count), **Estate**, **Plans**, **Timeline**, **Agents**; an **Assistant** button
  (Ctrl or Cmd+J) at the right; theme; user menu holding **Audit**, **Policy**, **Secrets**,
  **Agent keys**, **Settings**, **Sign out**.
- **Estate tree** at the left on wide screens, on the Estate pages and entity pages (not on the
  Inbox, Plans, Timeline or Agents, which use the full width). Each row carries the entity's top
  flag as in round 1.
- **Inbox**: B's ranked list with the evidence view, changed as below.
- **Estate**: the coverage matrix as the Estate page. Entity pages with tabs as in C.
- **Reports**: a column heading of the matrix opens that column across the estate (Backups,
  Health, Expiry, Drift, Updates, Hygiene). The same reports are listed in the command bar under
  "Reports" and linked from the Inbox's Quiet panel, so no report is reachable by one path only.
- **Ask**: the full Ask screen (History rail, as built) stays, reached from the panel's "Open in
  Ask" and from the command bar. It is not a top bar link; the Assistant button is the way in.

### Round-1 weak spots, each with the fix to draw

1. **No home for expiry in the matrix**: add an **Expiry** column (certificate, domain and key
   expiry for the service). The matrix is then eight columns; show how it holds at 1440 and what
   it does at 390 (a list of services with only their gaps, each row opening the entity page).
2. **One inbox item per decision**: the image update and its deploy plan are one item ("Deploy
   media-server 1.43.0", with the update as evidence). An agent's proposed plan is the agent-run
   item, not a second one. The inbox then has eight items.
3. **Rank carried by order alone**: the inbox is grouped under three headings, **Cannot wait**
   (pending plans, open incidents, failed backups), **This week** (missing backups, expiring
   certificates, overdue proofs, agents waiting) and **When you can** (drift, updates). Headings
   are text with a count; no new hue.
4. **Overloaded dashed circle**: no two needs-action states that can appear in the same view share
   an icon. Keep `CircleDashed` for Plan pending (it is built). Give Backup missing, Coverage gap,
   Proof none, Drift unchecked and Run submitted distinct icons; say which in the report.
5. **Diff removal hard to see**: propose the smallest change that makes a removed line plainly
   different from a context line in both themes without using red or amber. A new token pair is
   allowed if it is needed; check its contrast (text 4.5:1) and list it.
6. **Count badges**: a bare number on action solid breaks icon-plus-label. Draw counts as plain
   text beside the label ("Inbox 8"), with the accessible name saying what is counted.
7. **Entity tabs scroll sideways at 390**: on narrow, the tabs become a select-like menu button
   showing the current tab.
8. **"pinned" used twice**: the Update state is renamed **held** ("held at 1.42.1"); the matrix
   column stays "Image-pinned".

## The assistant panel

A right-side panel, about 420 px on wide screens, a full-height sheet on narrow. It is the Ask
conversation (the built patterns: Conversation, Message, Prompt Input, citation chips, the sources
line) in a narrower column, not a second chatbot.

- **Opening**: the Assistant button, Ctrl or Cmd+J, any "Ask about this" link, or a question typed
  in the command bar (the bar no longer shows answers itself; it hands the question to the
  panel). The command bar keeps go-to and run.
- **Context header**: a chip row naming what the panel can see: the view ("Inbox", "Coverage",
  "photos · Backups tab", "plan-0041", "Timeline, last 24 h") and, when something is selected, the
  selection ("item: Disk pressure on vm-example-03"). Each chip can be removed; "whole realm" is
  the fallback. The context follows the page while the panel is docked, and a line in the
  conversation marks the change ("Now looking at: photos").
- **"Here I can"**: under the header, three or four suggested prompts and the tools this view
  offers, as chips. A read-only tool has a plain icon; a tool that proposes a change is marked
  "makes a plan". Drawn sets:
  - Inbox: "Summarise what cannot wait", "Group related items", "Snooze updates until Monday"
    (makes a plan), "Draft plans for the two backup items" (makes a plan).
  - Coverage: "Where are the gaps in Restore-tested?", "Compare wiki with dns", "Draft plans to
    close the backup gaps" (makes a plan).
  - Service page (photos): "Explain photos", "Why is it slow?" (starts an investigator run),
    "Show the last 5 backups", "Schedule a restore test" (makes a plan).
  - Plan (plan-0041): "Explain this diff", "What breaks if this fails?", "Has this image been
    deployed before?".
  - Timeline: "What changed before the disk alert?", "Only show vm-example-03".
  - Agent run: "Summarise the run so far", "Why hypothesis 2 was ruled out".
- **The panel never executes a write.** A change it proposes appears in the conversation as a
  plan card stub (title, target, "pending", "Review plan"), which opens the plan page. Approval
  stays on the plan page with the raw change (ADR-0009, TASK-86).
- **Tool calls are shown**: each turn lists its tool calls with the round-1 tool-call row,
  collapsed to one line ("3 tool calls") and expandable.
- **Rich answer blocks**: an answer can hold, besides cited sentences, a **table**, a **chart**
  and a **diagram**. Draw one of each: a table of the last five `photos` backups (time, size,
  verify, duration) on the service page; a chart of disk use on `vm-example-03` with the forecast
  on the incident item; a small dependency diagram of `media-server`'s blast radius on the plan
  page. Each block has a caption, a source citation, and "Open in page" where a page shows the
  same data. Blocks obey Signal: one series colour, threshold in neutral, states as pills. Which
  blocks and tools exist is being analysed separately; draw these three as representative.
- **View actions**: on the Inbox the assistant can act on the view itself without a plan when the
  action is reversible view state (filter, group, sort, select). Show "Group related items"
  producing a grouped inbox with an "Undo grouping" control on the page and a line in the
  conversation saying what it did. Snooze and dismiss carry a reason and are audited, as when the
  operator does them.
- **Continuity**: the panel's conversation is an ordinary conversation. "Open in Ask" opens it on
  the full Ask screen, where the History rail lists it with its context chip. "New conversation"
  in the panel starts another.
- **States to draw**: closed; open and empty (context, "Here I can"); streaming; answered with
  chips and a rich block; a proposed plan stub; a refusal ("That needs a plan. I have drafted
  it." is the normal path; a refusal is for something the policy does not allow the assistant to
  propose); the model unavailable.
- **Docked versus overlay** (variant 2): docked narrows the page (the estate tree collapses to
  icons when both are open under about 1280 px); overlay covers the right of the page with a
  scrim-less shadow and closes on navigation. On narrow both are the same full sheet.

## Screens

One page, `hybrid.html`, with the mock-up controls kept apart from the product as in round 1:
screen, theme, width (1440 and 390), landing variant, panel variant, and panel open or closed.

1. Inbox (nothing selected, with the Quiet panel).
2. Inbox with the incident selected (evidence view).
3. Estate: coverage matrix.
4. Service page `photos`: Overview tab, and the Backups tab.
5. Backups report (from the matrix column).
6. Plan `plan-0041` (approve).
7. Timeline.
8. Agent run.
9. Ask, full screen, showing a conversation that began in the panel.

Every screen works with the panel open, showing that view's context and "Here I can". The
answered, plan-stub and rich-block states are shown on the screens named above.

Fixture: round 1's, with the changes above. Placeholders only.

## Form

As round 1: `build.mjs` and `src/` under `docs/design/product/round-2/`, real Signal tokens,
self-contained pages, no network request. Reuse round 1's sources by copying what is needed into
round 2 (round 1 stays unchanged). `index.html` is a short overview: what changed since round 1,
the two variants with their trade-offs, the weak-spot fixes, and the updated design-system
additions section.

**Links between pages and to a screen use `#fragment` only** (for example
`hybrid.html#service-panel-dark`), never a query string, and the pages read their state from the
fragment. The review copy is published in a viewer that passes only a plain fragment.

## What the round ends with

The operator confirms the hybrid (with a choice on each variant), or asks for changes. Then the
decision record is completed and the spec is written, taking in the findings of the assistant
tools and capabilities analysis.
