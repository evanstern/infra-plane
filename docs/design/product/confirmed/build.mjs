// Emits hybrid.html and index.html from src/. No dependencies.
// Run: node docs/design/product/confirmed/build.mjs
// The confirmed design: round 2's mock-up with the operator's answers carried in (TASK-96).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  assistantButton,
  cappedTableBlock,
  chartBlock,
  compareChart,
  confirmation,
  contextTemplates,
  diagramBlock,
  diffBlock,
  entityBlock,
  fxMark,
  HERE_META,
  hereSets,
  logBlock,
  planBlock,
  realmChip,
  realmChipBack,
  statBlock,
  tableBlock,
  toolSets,
  turnTemplates,
} from "./src/assistant.mjs";
import * as F from "./src/fixture.mjs";
import { renderHybrid } from "./src/hybrid.mjs";
import { actor, diffView, icon, pill, sizeTrend, toolRow } from "./src/parts.mjs";
import { shellIcons } from "./src/shell.mjs";
import { BACKUP_BUILT, CHANGED, EXTRA, families, findState, PROPOSED } from "./src/states.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, p), "utf8");

// The real Signal tokens, copied verbatim from the UI package: space tokens, light and dark blocks.
const tokensSrc = readFileSync(join(here, "../../../../packages/ui/src/styles/tokens.css"), "utf8");
const block = (re) => {
  const m = re.exec(tokensSrc);
  if (!m) throw new Error(`token block not found: ${re}`);
  return m[0];
};
const LIGHT = block(/^:root:not\(\[data-theme\]\),\n\[data-theme="light"\] \{[\s\S]*?^\}/m);
const DARK = block(/^\[data-theme="dark"\] \{[\s\S]*?^\}/m);
const tokens = [block(/^:root \{[\s\S]*?^\}/m), LIGHT, DARK].join("\n\n");

// ---- Contrast of the diff pairs (fix 5), computed from the tokens -------------------------------
const tokenMap = (css) =>
  Object.fromEntries([...css.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return ((hi + 0.05) / (lo + 0.05)).toFixed(2);
};
const contrast = Object.fromEntries(
  [
    ["light", tokenMap(LIGHT)],
    ["dark", tokenMap(DARK)],
  ].map(([name, t]) => [
    name,
    {
      delText: ratio(t["--pill-neutral-fg"], t["--pill-neutral-bg"]),
      delMark: ratio(t["--fg"], t["--pill-neutral-bg"]),
      delVsCtx: ratio(t["--pill-neutral-bg"], t["--bg-panel"]),
      r1Text: ratio(t["--fg-muted"], t["--bg-sunken"]),
      r1VsCtx: ratio(t["--bg-sunken"], t["--bg-panel"]),
      addText: ratio(t["--fg"], t["--pill-ok-bg"]),
    },
  ]),
);

const seg = (name, label, items) =>
  `<div class="rc-group"><span class="rc-label" id="rc-${name}">${label}</span><div class="seg" role="group" aria-labelledby="rc-${name}">${items.map(([v, l]) => `<button type="button" data-set="${name}:${v}" aria-pressed="false">${l}</button>`).join("")}</div></div>`;
const sel = (name, label, items) =>
  `<div class="rc-group"><label class="rc-label" for="rc-${name}-sel">${label}</label><select id="rc-${name}-sel">${items.map(([v, l, hidden]) => `<option value="${v}"${hidden ? " hidden" : ""}>${l}</option>`).join("")}</select></div>`;

const SEARCH = {
  hybrid:
    "Interactive mock-up of the confirmed layout of a homelab control plane: an attention inbox as the landing page, an estate tree with a coverage matrix and entity pages, and an assistant panel beside every page with a pinned context bar for its tools, inline confirmation of record writes and plans shown in the conversation. Ten screens in light and dark, from desktop to phone width, with placeholder data only.",
  index:
    "Overview of the confirmed product design for a homelab control plane after two design rounds. It lists the nine decisions the operator made, what changed since the second round, the screens of the mock-up with links, what is still open, what the mock-up still shows to be weak, and the proposed design-system additions.",
};

function hybridPage() {
  const css = ["base.css", "components.css", "b.css", "c.css", "hybrid.css"]
    .map((f) => read(`src/${f}`))
    .join("\n");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>infra-plane · product · the confirmed design</title>
<meta name="claude:search" content="${SEARCH.hybrid}">
<script>${read("src/head.js")}</script>
<style>
${tokens}

${css}
</style>
</head>
<body>
<div class="round-controls" role="group" aria-label="Mock-up controls (not part of the design)">
<span class="rc-title">The confirmed design</span>
<span class="rc-note">Controls, not part of the design</span>
${sel("screen", "Screen", F.SCREENS)}
${seg("theme", "Theme", [
  ["light", "Light"],
  ["dark", "Dark"],
])}
${seg("width", "Width", [
  ["w1600", "1600"],
  ["wide", "1440"],
  ["w1280", "1280"],
  ["w1170", "1170"],
  ["w820", "820"],
  ["narrow", "390"],
])}
${seg("panel", "Assistant", [
  ["closed", "Closed"],
  ["open", "Open"],
])}
${sel("pstate", "Panel shows", [
  ["empty", "Empty"],
  ["streaming", "Streaming"],
  ["answered", "Answered"],
  ["stub", "Plan in chat"],
  ["refusal", "Refusal"],
  ["offline", "Model unavailable"],
  ["custom", "Conversation", true],
])}
<nav class="rc-links" aria-label="Pages of the confirmed design"><a href="index.html">Overview</a></nav>
</div>
<div class="stage"><div class="frame" data-slot="mockup">
${renderHybrid()}
</div></div>
<template id="ic-sun">${shellIcons.sun}</template>
<template id="ic-moon">${shellIcons.moon}</template>
<template id="ctx-realm">${realmChip}</template>
<template id="ctx-realm-back">${realmChipBack}</template>
${contextTemplates()}
${turnTemplates()}
<script type="application/json" id="here-meta">${JSON.stringify(HERE_META)}</script>
<script>
${read("src/app.js")}
</script>
</body>
</html>
`;
}

// ---- Overview ---------------------------------------------------------------------------------------

const link = (frag, label, primary = false) =>
  `<a${primary ? ' class="primary"' : ""} href="hybrid.html#${frag}" data-href="hybrid.html#${frag}">${label}</a>`;
function additions() {
  const famRows = (list, tag = "") =>
    families(list)
      .map((fam) => {
        const pills = list
          .filter((s) => s.family === fam)
          .map((s) => pill(s.family, s.state))
          .join("");
        return `<div class="fam-row"><div class="fam-name">${fam}${tag ? `<span class="muted">${tag}</span>` : ""}</div><div class="fam-pills" data-theme="light">${pills}</div><div class="fam-pills" data-theme="dark">${pills}</div></div>`;
      })
      .join("");
  const comp = (title, sub, body, cls = "", flush = false) =>
    `<section class="comp${cls ? ` ${cls}` : ""}"><header><h3>${title}</h3><p>${sub}</p></header><div class="comp-body${flush ? " flush" : ""}">${body}</div></section>`;
  const WAS = { "Update:held": ["Pin", "pinned"], "Coverage:gap": ["SquareDashed", "gap"] };
  const WHY = {
    "Coverage:gap":
      "A square with a cross: the box is not ticked. The first build used a dashed square, which did not read at 14 px (C4). The solid outline does, and the square keeps it apart from the circle states.",
    "Drift:unchecked": "An eye, struck out: nobody has looked.",
    "Run:submitted": "A paper plane: sent, not yet picked up.",
    "Update:held":
      "Icon unchanged. Renamed from pinned (fix 8); the matrix column stays Image-pinned.",
  };
  const changedRows = CHANGED.map((key) => {
    const [fam, st] = key.split(":");
    const s = findState(fam, st);
    const [oldIcon, oldLabel] = WAS[key] ?? ["CircleDashed", s.label];
    const old = `<span class="pill" data-hue="${s.hue}" data-rung="${s.rung}"${s.dashed ? " data-dashed" : ""}>${icon(oldIcon)}${oldLabel}</span>`;
    return `<tr><th scope="row">${fam}</th><td><span data-theme="light" class="swatch">${old}</span><span data-theme="dark" class="swatch">${old}</span></td><td><span data-theme="light" class="swatch">${pill(fam, st)}</span><span data-theme="dark" class="swatch">${pill(fam, st)}</span></td><td><code>${s.icon}</code></td><td>${WHY[key]}</td></tr>`;
  }).join("");
  const d = F.DRIFT;
  const diffCell = (theme, cls, label) =>
    `<div class="diff-cmp" data-theme="${theme}"><p class="diff-cmp-l">${label}</p>${diffView(d, "Repo against host", cls)}</div>`;
  const c = contrast;
  const here = hereSets().replace(/ hidden>/g, ">");
  const hereOf = (k, src = here) => {
    const m = new RegExp(
      `<div class="here-set[^"]*" data-here="${k}"[^>]*>[\\s\\S]*?</div>(?=\\n<div class="here-set|$)`,
    ).exec(src);
    return m ? m[0] : "";
  };
  const tools = toolSets().replace(/ hidden>/g, ">");
  const chips = `<div class="prompt demo-prompt"><div class="prompt-field"><div class="ctx-chips"><span class="scope-chip ctx-chip" data-selection>${icon("link")}<span class="cc-label">item: Disk pressure on vm-example-03</span><button type="button" class="scope-x" aria-label="Remove the item from the context">${icon("close")}</button></span></div><textarea rows="2" aria-label="Prompt (not live on this page)" placeholder="Ask about this view"></textarea></div></div><div class="prompt demo-prompt" style="margin-top:10px"><div class="prompt-field"><div class="ctx-chips">${realmChipBack.replace(/ data-action="[^"]*"/, "")}</div><textarea rows="2" aria-label="Prompt (not live on this page)" placeholder="Ask about this view"></textarea></div></div>`;
  const sugChip = ([, label, fx]) =>
    `<button type="button" class="prompt-chip"><span class="pc-label">${label}</span>${fxMark(fx)}</button>`;
  const barDemo = (ic, name, n, open) =>
    `<div class="ctx-bar demo-bar"><button type="button" class="ctxb-toggle" aria-expanded="${open}"><span class="ctxb-ic">${icon(ic)}</span><span class="ctxb-name"><span class="sr-only">Looking at </span><span class="strong">${name}</span></span><span class="ctxb-count"><span class="sr-only">, </span>${n} tools<span class="sr-only">. Tools here</span></span>${icon("chevronDown", "ctxb-caret")}</button>${open ? `<div class="ctxb-tools" role="region" aria-label="Tools here (sample)" tabindex="0">${hereOf("service", tools)}<p class="ctxb-ctx">This view is sent with each question, as ids. <span class="linkish">Leave this view out</span></p></div>` : ""}</div>`;
  const cellMap = [
    [
      "Backed up",
      "The subject has a backup flag among no backup, verification failed, overdue, size drop",
      "The worst of them, in the order the server sorts by",
      [
        ["Backup flag", "no-backup"],
        ["Backup flag", "verification-failed"],
        ["Backup flag", "overdue"],
        ["Backup flag", "size-drop"],
      ],
    ],
    [
      "Backed up",
      "No such flag",
      "The verification state of the newest backup",
      [
        ["Verification", "verified"],
        ["Verification", "unverified"],
        ["Verification", "pending"],
      ],
    ],
    [
      "Restore-tested",
      "The subject has a proof flag among restore failed, unproven, proof stale",
      "The worst of them",
      [
        ["Backup flag", "restore-failed"],
        ["Backup flag", "unproven"],
        ["Backup flag", "proof-stale"],
      ],
    ],
    [
      "Restore-tested",
      "No such flag",
      "The newest proof passed, inside the age limit (180 days by default)",
      [["Restore proof", "passed"]],
    ],
  ]
    .map(
      ([col, when, shows, pills]) =>
        `<tr><th scope="row">${col}</th><td>${when}</td><td>${shows}</td><td><span class="pill-wrap">${pills.map(([f, st]) => pill(f, st)).join("")}</span></td></tr>`,
    )
    .join("");
  const demoCalls = [
    {
      tool: "backups.recent",
      args: '{"key":"service:photos","last":5}',
      ms: "0.4 s",
      result: "5 backups, all verified.",
      raw: '{"backups":5,"verified":5}',
      effect: "read",
    },
    {
      tool: "ui.navigate",
      args: '{"tab":"backups"}',
      ms: "0.1 s",
      result: "The page is on the Backups tab.",
      raw: '{"tab":"backups","writes":0}',
      effect: "ui",
    },
    {
      tool: "inbox.snooze",
      args: '{"items":["drift"],"until":"Mon 09:00"}',
      ms: "0.0 s",
      result: "Waits for your confirmation.",
      raw: '{"status":"awaiting_confirmation"}',
      effect: "record",
    },
    {
      tool: "plan_change",
      args: '{"kind":"backup.run","vmid":103}',
      ms: "0.5 s",
      result: "Proposed plan-0043.",
      raw: '{"plan":"plan-0043"}',
      effect: "change",
    },
  ];
  return `<section class="additions" id="additions" aria-labelledby="additions-h">
<h2 id="additions-h">Design-system additions</h2>
<p class="lede">What the confirmed design needs that Signal does not have yet: the proposals of rounds 1 and 2, less what is now built, plus the panel pieces of this revision (the context bar, the "Now looking at" card, the suggestion row, the panel mode toggle, the top bar menu, and the inline confirmation). The spec evaluates them. Every colour is an existing Signal token. The only tokens proposed are three chart tokens, each an alias of an existing value.</p>

<h3 style="margin-top:20px" id="backups-built">Backups: the built families replace the proposed ones</h3>
<p class="lede">Backup proof is built (TASK-39, spec 030). The proposed <code>Backup</code> and <code>Proof age</code> families, the Sparkline and the Age meter are <b>dropped</b>. The pages use <code>Verification</code>, <code>Restore proof</code> and <code>Backup flag</code> as built, with their icons and rungs, and the built size trend: ${sizeTrend([202, 204, 207, 209, 212])}</p>
<div class="fam"><div class="fam-row head"><div>Family</div><div>Light</div><div>Dark</div></div>${famRows(BACKUP_BUILT, "built")}</div>
<p class="lede" style="margin-top:14px">How a matrix cell picks one of them:</p>
<table class="plain cellmap"><thead><tr><th scope="col">Column</th><th scope="col">When</th><th scope="col">The cell shows</th><th scope="col">States</th></tr></thead><tbody>${cellMap}</tbody></table>
<p class="lede">Two things the built families bring that the design has to live with. <b>Rungs.</b> "proof stale" and "unproven" are pale, passive states as built, yet a stale proof is an inbox item under This week; "overdue" is mid. Only "no backup", "restore failed" and "verification failed" are solid. <b>Shared icons.</b> The built flags reuse icons that mean something else beside them: "verification failed" has the filled cross of a failed outcome on the action blue, "proof stale" has the stale-data marker's icon, "unproven" has the question mark of "unverified", "overdue" has the clock of a stale citation. Round 2's rule that no two needs-action states in one view share an icon holds for the proposed families and not for these.</p>

<h3 style="margin-top:28px">Fix 4: states leave the dashed circle; fix 8: pinned becomes held</h3>
<p class="lede"><code>CircleDashed</code> stays on Plan pending, which is built. Backup missing and Proof none no longer need an icon: "no backup" and "unproven" are built. Still on the dashed circle, all built and none a needs-action state: Step pending, Verification pending and the anonymous actor tag.</p>
<table class="plain changed"><thead><tr><th scope="col">Family</th><th scope="col">Before</th><th scope="col">Now</th><th scope="col">Icon</th><th scope="col">Why this one</th></tr></thead><tbody>${changedRows}</tbody></table>

<h3 style="margin-top:28px">Fix 5: a removed line in the diff</h3>
<p class="lede">The smallest change that worked: the removed line moves from <code>--bg-sunken</code> with <code>--fg-muted</code> to the neutral pill pair, <code>--pill-neutral-bg</code> with <code>--pill-neutral-fg</code>; its text is struck through; its gutter mark is in <code>--fg</code>. No red, no amber, no new token.</p>
<div class="diff-grid">${diffCell("light", "r1", "Round 1, light")}${diffCell("light", "", "Round 2, light")}${diffCell("dark", "r1", "Round 1, dark")}${diffCell("dark", "", "Round 2, dark")}</div>
<table class="plain"><thead><tr><th scope="col">Pair</th><th scope="col">Light</th><th scope="col">Dark</th><th scope="col">Needs</th></tr></thead><tbody>
<tr><th scope="row">Removed text on its line: <code>--pill-neutral-fg</code> on <code>--pill-neutral-bg</code></th><td class="mono">${c.light.delText}:1</td><td class="mono">${c.dark.delText}:1</td><td>4.5:1 text</td></tr>
<tr><th scope="row">Gutter mark: <code>--fg</code> on <code>--pill-neutral-bg</code></th><td class="mono">${c.light.delMark}:1</td><td class="mono">${c.dark.delMark}:1</td><td>4.5:1 text</td></tr>
<tr><th scope="row">Added text on its line: <code>--fg</code> on <code>--pill-ok-bg</code> (unchanged)</th><td class="mono">${c.light.addText}:1</td><td class="mono">${c.dark.addText}:1</td><td>4.5:1 text</td></tr>
<tr><th scope="row">Removed line against a context line: <code>--pill-neutral-bg</code> on <code>--bg-panel</code></th><td class="mono">${c.light.delVsCtx}:1</td><td class="mono">${c.dark.delVsCtx}:1</td><td>no rule; round 1 was ${c.light.r1VsCtx}:1 and ${c.dark.r1VsCtx}:1</td></tr>
</tbody></table>

<h3 style="margin-top:28px">State families still proposed</h3>
<p class="lede">As proposed in round 1, with the changes above applied. Amber does not appear. Red appears on failed, on <code>expired</code> and on <code>down</code>.</p>
<div class="fam"><div class="fam-row head"><div>Family</div><div>Light</div><div>Dark</div></div>${famRows(PROPOSED)}${famRows(EXTRA, "needed by the matrix")}</div>

<h3 style="margin-top:28px">Page and panel pieces</h3>
<p class="lede">Anatomy only. These follow the theme of this page: use the theme control at the top. Citation chips open their card on the mock-up page, not here.</p>
<div class="comp-grid">
${comp("Count as text (fix 6)", 'A count is plain text beside its label. The accessible name says what is counted: "Inbox, 8 items need you".', `<div class="comp-row demo-nav"><span class="demo-nav-a" aria-hidden="true">Inbox <span class="n mono">8</span></span><span class="demo-nav-a" aria-hidden="true">Plans <span class="n mono">2</span></span><span class="demo-nav-a" aria-hidden="true">Agents <span class="n mono">1</span></span></div>`)}
${comp("Inbox rank heading and group (fix 3, C2)", "Rank is a heading with a count. A group made by the assistant sits under the heading of its most urgent item and says how many it holds.", `<div class="inbox-group demo-group"><h2><span>Cannot wait <span class="n mono">5</span></span></h2></div><div class="cluster" style="margin:8px 10px"><h3>${icon("group")}<span class="mono">vm-example-03 and wiki</span><span class="cl-n">3 items</span><span class="cl-note muted">One host: the disk alert, and two gaps on the service that fills it.</span></h3></div>`, "", true)}
${comp("Context bar", "Pinned under the panel header: the view's name and its tool count, on one line. It is a button; it expands to \"Tools here\" and collapses again. The view is named here and nowhere else in the panel's chrome.", `${barDemo("bell", "Inbox", 17, false)}`, "", true)}
${comp("Context bar, expanded", "The tool list scrolls inside itself, 240 px at most, so the conversation keeps its place. Its last line holds the way to leave the view out of the context.", barDemo("stack", "photos", 14, true), "", true)}
${comp('"Now looking at" card', "A page change appends it at the end of the conversation, with the new view's suggested prompts. Consecutive page changes leave one card. An earlier change of view, between turns, is a one-line marker.", `<section class="now-card" aria-label="Now looking at Coverage (sample)"><p class="now-h"><span class="now-ic">${icon("realm")}</span><span>Now looking at <span class="strong">Coverage</span></span></p>${hereOf("coverage")}</section><p class="ctx-marker" style="margin-top:12px"><span>Now looking at: <span class="strong">photos</span></span></p>`)}
${comp("Suggestions above the prompt field", 'After a turn: the view\'s prompts as one row of chips while the reader is at the end of the conversation, and "Jump to the end" in the same slot otherwise. The slot keeps one height.', `<div class="sug-slot" data-end="true"><div class="sug-strip" style="margin:0;padding:0">${F.ASSIST_PROFILES.coverage.suggestions.map(sugChip).join("")}</div></div><div class="sug-slot" data-end="false"><div class="sug-away"><span class="btn">${icon("down")}Jump to the end</span><span class="muted">Suggestions for this view are there.</span></div></div>`)}
${comp("Selection chip, in the prompt field", 'The prompt field holds a chip only for what the context bar does not say: the selection, removable, or the dashed "whole realm" chip when the operator has left the view out, with the way back.', chips)}
${comp("Panel mode toggle", "In the panel header. The label is the current mode; the accessible name says the mode and what the button switches to. Not shown under 1000 px, where the panel can only lie over the page.", `<div class="comp-row"><span class="btn ghost">${icon("dock")}Docked</span><span class="btn ghost">${icon("overlay")}Overlay</span></div><p class="muted" style="font-size:12px;margin-top:8px">Accessible names: "Panel is docked beside the page. Switch to overlay." and "Panel is an overlay on the page. Switch to docked."</p>`)}
${comp("Top bar menu", 'Under 1280 px the Inbox link stays and the other four links are one menu button. It shows the current page when it holds it, and "More" otherwise.', `<div class="comp-row demo-nav"><span class="demo-nav-a" aria-hidden="true">Inbox <span class="n mono">8</span></span><span class="btn ghost">${icon("menu")}More${icon("chevronDown")}</span><span class="btn ghost" style="background:var(--bg-selected);font-weight:600">${icon("menu")}Estate${icon("chevronDown")}</span></div>`)}
${comp("Suggestion chip", 'A starter prompt from the view\'s profile. It carries the effect mark when it is more than reading: this view, asks first, makes a plan. "Starts a run" is kept and is not yet a class.', `<div class="demo-here">${hereOf("inbox")}</div>`)}
${comp("Effect marks", "Four classes. Read has no mark.", `<div class="comp-row"><span class="muted">read: no mark</span>${fxMark("ui")}${fxMark("record")}${fxMark("change")}${fxMark("run")}</div>`)}
${comp('"Tools here" list', "The content of the expanded context bar: the view's tools first, the base set after, each with its effect class. The plan kinds a view may propose sit on plan_change.", `<div class="demo-here">${hereOf("plan", tools)}</div>`)}
${comp("Tool row", "Round 1's tool-call row, renamed. Number, effect, capability id, arguments, time, result, raw result. A turn's rows are its steps block, folded to one line.", `<ol class="tools">${demoCalls.map((x, n) => toolRow(x, n)).join("")}</ol>`, "", true)}
${comp("Confirmation", 'A record write asks first, inline: one sentence, every record as a plain row, the reason and the two buttons on one line. No card frame, no band, no fill: only a plan uses the plan card. Then one settled line with the operator\'s tag, "via assistant", and Undo while it can be undone.', `${confirmation()}<p class="cf-settled demo-settled" style="display:flex;margin-top:12px">${icon("check")}<span>${actor(["operator", F.OPERATOR, "assistant"])} snoozed 1 item until Monday 09:00. The reason is in the audit log. <span class="linkish">Undo</span> <span class="muted">is offered until the snooze ends.</span></span></p>`)}
${comp("View action line", "What a ui intent did to the page, with its undo. It writes nothing, so it does not ask.", `<p class="view-act demo-va">${icon("group")}<span><span class="strong">View changed.</span> The inbox is grouped by related entity, under the rank headings.</span><button type="button" class="btn">${icon("undo")}Undo grouping</button></p>`)}
</div>

<h3 style="margin-top:28px" id="blocks">Display blocks</h3>
<p class="lede">The model picks the shape; the data comes from a tool result by its handle. Every block has a caption, the handle's source as a citation, one column, "Open full size", and a cap line when the result was cut (200 rows, 500 log lines).</p>
<h4 class="phase">Phase 1 (TASK-92, and the plan block with TASK-93): drawn as the normal case</h4>
<div class="comp-grid">
${comp("table", "Typed columns; states are pills.", tableBlock())}
${comp("table, capped", "The cap line, then the link to the page with the same filter.", cappedTableBlock())}
${comp("entity", "One VM, service, share or disk. Two make a comparison.", entityBlock("wiki", "e1"))}
${comp("log", "Timestamped lines in a scrolling well; capped at 500.", logBlock())}
${comp("plan", "The plan card in one column. Approve enables after the raw change has been opened.", planBlock("plan-0041"))}
${comp("plan, destructive", "The amber band, the loss list, and no approve control in chat.", planBlock("plan-0048"))}
</div>
<h4 class="phase">Phase 2 (TASK-95): kept from the first build, and stat added</h4>
<div class="comp-grid">
${comp("chart", "One series in chart-1, the forecast dashed, the limit in chart-threshold, the last value as text, the data behind a disclosure.", chartBlock())}
${comp("stat", "Up to four headline numbers, each also in a cited sentence.", statBlock())}
${comp("diff", "The unified diff with fix 5's removed line.", diffBlock())}
${comp("diagram", "A structured graph, not model-written Mermaid. Nodes are entities with their state as a pill.", diagramBlock())}
</div>

<h3 style="margin-top:28px" id="chart-tokens">Chart tokens (proposed)</h3>
<p class="lede">The minimum a chart needs, each an alias of an existing value, in a block marked proposed in the page's styles. No colour is added.</p>
<table class="plain"><thead><tr><th scope="col">Token</th><th scope="col">Alias of</th><th scope="col">Use</th></tr></thead><tbody>
<tr><th scope="row"><code>--chart-1</code></th><td><code>--ic-accent</code></td><td>The first series, its forecast (dashed) and its last-value dot.</td></tr>
<tr><th scope="row"><code>--chart-2</code></th><td><code>--fg</code></td><td>A second series, in full ink. It always has a different dash as well, so hue is never the only difference.</td></tr>
<tr><th scope="row"><code>--chart-threshold</code></th><td><code>--ic-neutral</code></td><td>A limit or quota line. Neutral: crossing it is said in text and by a state pill, not by colour.</td></tr>
</tbody></table>
<div class="comp-grid">${comp("Two series and a threshold", "Each line is labelled at its end; there is no legend to match by colour.", `<div style="padding:10px">${compareChart()}</div>`, "", true)}</div>
<p class="lede" style="margin-top:16px">Unchanged from round 1 and used as drawn there: blast radius list, coverage cell, entity header, timeline row and incident group. Dropped in round 2: Sparkline, Age meter, the Backup and Proof age families, the plan card stub. The panel button is ${assistantButton.replace(/ data-action="[^"]*"/, "").replace(/ aria-controls="[^"]*"/, "")}</p>
</section>`;
}

function indexPage() {
  const rows = (list) =>
    list
      .map(
        (cells) =>
          `<tr><th scope="row">${cells[0]}</th>${cells
            .slice(1)
            .map((c, n) => `<td${n === cells.length - 2 ? ' class="nowrap"' : ""}>${c}</td>`)
            .join("")}</tr>`,
      )
      .join("");
  const decided = rows([
    [
      "1. How the assistant writes infra-plane's own records",
      "One confirm in chat, listing every record.",
      `${link("inbox-panel-in3", "The confirmation")}<br>${link("inbox-panel-in3-confirmed", "Settled, with Undo")}`,
    ],
    [
      "2. What a profile does to tools",
      "Reads are prioritised, never removed. Writes are restricted to the view.",
      link("plan-panel-tools", "Tools on a plan: no write"),
    ],
    [
      "3. The NAS adapter",
      "In-process and read-only, behind a Storage port. The port must allow several adapters and several instances.",
      "Not drawn: no screen reads the NAS",
    ],
    [
      "4. Diagrams in chat",
      "Structured graphs, not model-written Mermaid.",
      link("plan-panel-answered", "Diagram block"),
    ],
    [
      "5. Pass-through MCP tools",
      "After the auth gateway (TASK-73). The plans must carry it so it is not forgotten.",
      "Not drawn: no <code>ext.*</code> tool in any list",
    ],
    [
      "6. Approval in chat",
      "A non-destructive plan can be approved in its block once the raw change has been opened. A destructive plan is approved only on the plan page.",
      `${link("inbox-panel-stub", "Non-destructive")}<br>${link("service-panel-stub", "Destructive")}`,
    ],
    [
      "7. Starting an agent run",
      'As drawn for now, with its own "starts a run" mark. The operator judges it live.',
      link("service-panel", '"Why is it slow?"'),
    ],
    ["8. Landing page", "The Inbox.", link("inbox", "Inbox")],
    [
      "9. Docked or overlay",
      "Docked by default. A toggle in the panel header switches to overlay and back.",
      `${link("service-panel-answered", "Docked")}<br>${link("service-panel-answered-overlay", "Overlay")}`,
    ],
  ]);
  const calls = rows([
    [
      "A record confirmation must not look like a plan",
      "The confirmation is a compact inline block: no card frame, no band, no header strip. Only a plan uses the plan card.",
      link("inbox-panel-in3-in5", "Both in one conversation"),
    ],
    [
      "The header must not crowd between the drawn widths",
      "Under 1280 px the top bar links collapse before the Assistant button is squeezed. The Inbox link stays; the other four are one menu button.",
      `${link("inbox-w1170", "At 1170")}<br>${link("coverage-panel-w1280", "At 1280")}`,
    ],
    [
      "The docked panel hides the estate tree under 1600 px",
      "A Tree button beside the breadcrumb opens it as a drawer. From 1600 px the tree, the page and the panel all show.",
      `${link("coverage-panel", "At 1440")}<br>${link("coverage-panel-w1600", "At 1600")}`,
    ],
  ]);
  const changed = rows([
    [
      "The landing page is the Inbox",
      "The matrix-first variant is gone from the product and from the mock-up controls. The wordmark and an empty fragment both lead to the Inbox.",
      link("inbox", "Inbox"),
    ],
    [
      "The panel's mode is a product control",
      'The panel header holds a toggle. Its label is the current mode, "Docked" or "Overlay", and its accessible name says the mode and what it switches to. The choice persists across screens. Under 1000 px the panel can only lie over the page, so the toggle is not shown there. The mock-up\'s own "Panel" control is gone.',
      `${link("service-panel-answered", "Docked")}<br>${link("service-panel-answered-overlay", "Overlay")}`,
    ],
    [
      '"Tools here" is a pinned context bar',
      "One line under the panel header: the view's name and its tool count. It does not scroll with the conversation. It expands to the tool list, which scrolls inside itself (at most 240 px), and collapses again.",
      `${link("service-panel", "The bar")}<br>${link("service-panel-tools", "Expanded")}`,
    ],
    [
      'A page change adds a "Now looking at" card',
      "The card is appended at the end of the conversation with the new view's suggested prompts. A reader who was at the end is kept at the end, so the card is in view. Navigation never clears the conversation.",
      `${link("coverage-panel-in1-in2-in5", "After a long conversation")}<br>${link("coverage-panel-in1-in2-in5-tools", "With the tools open")}`,
    ],
    [
      "Suggestions sit above the prompt field",
      'After a turn, the view\'s suggestions are a row of chips above the prompt field while the reader is at the end of the conversation. Scrolled up, the same slot holds "Jump to the end". The slot has one height, so the conversation does not move when it changes.',
      link("coverage-panel-in1-in2-in5-cv2", "After a turn"),
    ],
    [
      "The view is named once in the panel's chrome",
      'The context bar names the view. The prompt field no longer repeats it: it holds a chip only for a selection, or the dashed "whole realm" chip when the operator has left the view out. "Leave this view out" is in the expanded bar. The placeholder is "Ask about this view".',
      `${link("inbox-incident-panel", "With a selection")}<br>${link("service-panel-tools-noview", "View left out")}`,
    ],
    [
      "The record confirmation is inline",
      "One sentence, the records as plain rows, the reason and the two buttons on one line, then a settled line. No frame, no band, no fill.",
      link("inbox-panel-in3", "The confirmation"),
    ],
    [
      "The top bar collapses under 1280 px",
      "The Inbox link stays, with its count. Estate, Plans, Timeline and Agents move into one menu button that shows the current page when it is one of them. Only the command bar field gives way: it shrinks, and under 800 px it is an icon. The Assistant button keeps its label down to 700 px.",
      `${link("inbox-w1170", "At 1170")}<br>${link("service-w820", "At 820")}`,
    ],
    [
      "The mock-up controls are fewer",
      "Screen, theme, width (1170 is added), panel open or closed, and what the panel shows. Landing and panel mode are no longer controls.",
      "",
    ],
  ]);
  const screens = [
    ["Inbox, nothing selected", "inbox", "inbox-panel-answered", "Summary with a stat block"],
    ["Inbox, incident selected", "inbox-incident", "inbox-incident-panel-answered", "Chart block"],
    [
      "Estate: coverage matrix",
      "coverage",
      "coverage-panel-answered-highlight",
      "Highlight and filter",
    ],
    ["Service page, Overview", "service", "service-panel-sv1", "Cited answer"],
    [
      "Service page, Backups tab",
      "service-backups",
      "service-backups-panel-answered",
      "Table block, tab switched",
    ],
    ["Backups, as built", "backups", "backups-panel-stub", "Two plan blocks"],
    ["Plan plan-0041", "plan", "plan-panel-answered", "Diagram block"],
    ["Timeline", "timeline", "timeline-panel-answered", "Cited answer"],
    ["Agent run", "run", "run-panel-rn3", "Log block, capped"],
    ["Ask, full screen", "ask", "", ""],
  ]
    .map(
      ([name, f, p, what], n) =>
        `<tr><th scope="row">${n + 1}. ${name}</th><td>${link(f, "Open")}</td><td>${p ? `${link(`${f}-panel`, "Empty")} · ${link(p, what)}` : "The panel is this screen"}</td><td>${link(`${f}-w1170`, "1170")} · ${link(`${f}-narrow`, "390")}${p ? ` · ${link(`${p}-narrow`, "390 with the sheet")}` : ""}</td></tr>`,
    )
    .join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>infra-plane · product · the confirmed design, overview</title>
<meta name="claude:search" content="${SEARCH.index}">
<script>document.documentElement.dataset.theme = location.hash.replace(/^#/, "").split("-").includes("dark") ? "dark" : "light";</script>
<style>
${tokens}

${read("src/base.css")}
${read("src/components.css")}
${read("src/b.css")}
${read("src/hybrid.css")}
${read("src/index.css")}
</style>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<main class="index" id="main" tabindex="-1">
<div class="top"><div>
<h1>Product · the confirmed design</h1>
<p class="lede">TASK-96. Two design rounds are done. The operator picked <b>Estate as the base with the Inbox as the queue</b>, saw it drawn in round 2 with an assistant panel on every page, confirmed it, answered its nine open decisions and asked for one fix. This is that design with the answers carried in: <a href="hybrid.html#inbox" data-href="hybrid.html#inbox">the mock-up</a> shows the decided design only. The decision record is <code>docs/decisions/task-96-product-ia.md</code>; the product spec, <code>docs/design/product/SPEC.md</code>, points at this picture. Round 2, with its variants, stays in <code>docs/design/product/round-2/</code>.</p>
</div>
<div class="rc-group"><span class="rc-label" id="th-l">Theme</span><div class="seg" role="group" aria-labelledby="th-l"><button type="button" data-theme-set="light" aria-pressed="true">Light</button><button type="button" data-theme-set="dark" aria-pressed="false">Dark</button></div></div></div>

<h2 id="decided">What was decided</h2>
<p class="lede">The operator's answers to the nine decisions of round 2. Decisions 1 to 5 and 7 belong to TASK-89, which turns them into ADRs; here they are the operator's word and what the mock-up draws.</p>
<table class="plain decisions">
<thead><tr><th scope="col">Decision</th><th scope="col">Answer</th><th scope="col">Where it is drawn</th></tr></thead>
<tbody>${decided}</tbody>
</table>
<p class="lede" style="margin-top:16px">Three calls are the orchestrator's, made while carrying the answers in. The operator may overrule them in review.</p>
<table class="plain decisions">
<thead><tr><th scope="col">Call</th><th scope="col">What is drawn</th><th scope="col">Where to look</th></tr></thead>
<tbody>${calls}</tbody>
</table>

<h2 id="changed">What changed since round 2</h2>
<p class="lede">The fix the operator asked for is the third to sixth rows. His words: the box "stays at the top, scrolls away, and then if I switch to a new page the tools dialog changes, but the chat stays scrolled far down and the dialog is now hidden up top". He did not want the chat cleared on a page change, nor the whole box pinned.</p>
<table class="plain">
<thead><tr><th scope="col">Change</th><th scope="col">What is drawn</th><th scope="col">Where to look</th></tr></thead>
<tbody>${changed}</tbody>
</table>
<p class="lede" style="margin-top:16px">Unchanged from round 2: the Inbox and its three rank headings, the coverage matrix and the entity pages, the backup screens as built, the four effect marks and "starts a run", the display blocks, approval in chat, view actions with their undo on the page, the sheet and its minimised bar at 390 px, and the full-screen Ask.</p>

<h2 id="screens">The screens</h2>
<table class="plain">
<thead><tr><th scope="col">Screen</th><th scope="col">Panel closed</th><th scope="col">Panel open</th><th scope="col">Other widths</th></tr></thead>
<tbody>${screens}</tbody>
</table>
<p class="lede">Panel states, on the photos page: ${link("service-panel", "empty")}, ${link("service-panel-streaming", "streaming")}, ${link("service-backups-panel-answered", "answered with a table")}, ${link("service-panel-stub", "a destructive plan")}, ${link("service-panel-refusal", "a refusal")}, ${link("service-panel-offline", "model unavailable")}. View actions: ${link("inbox-panel-in2-grouped", "the inbox, grouped")}, ${link("coverage-panel-answered-highlight", "the matrix, highlighted and filtered")}, ${link("timeline-panel-tl2-filtered", "the timeline, filtered")}. Continuity: ${link("ask", "the incident conversation on Ask")}, and ${link("plan-panel-sv1", "a conversation from photos, carried to the plan page")}. Widths: ${link("coverage-panel-w1600", "1600 docked, tree and panel")}, ${link("coverage-panel-w1280", "1280 docked, tree as a drawer")}, ${link("inbox-panel-answered-w1170", "1170")}, ${link("inbox-panel-answered-w820", "820")}.</p>

<h2 id="driving">Driving the page</h2>
<p class="lede">The strip above the mock-up sets the screen, theme, width (1600, 1440, 1280, 1170, 820, 390), whether the panel is open, and what it shows. It is not part of the design. All state is in the URL fragment as hyphen-joined words, for example <code>hybrid.html#coverage-panel-in1-in2-in5-tools-dark</code>; there is no query string, and a reload restores the state.</p>
<ul class="plain-list">
<li><b>The fix, step by step.</b> Open ${link("inbox-panel-in1-in2-in5", "a long conversation on the Inbox")} and go to Estate in the top bar. The bar under the panel header now says Coverage and its tool count; the conversation is still there, and its end holds "Now looking at Coverage" with that view's prompts. Click the bar to see the tools; the list scrolls inside itself.</li>
<li>Click a suggested prompt: it answers after a moment with that view's canned turn. A typed question plays the view's first answer. "3 tool calls" expands. After the answer, scroll to the end: the suggestions are above the prompt field. Scroll up: the slot offers "Jump to the end".</li>
<li>The toggle in the panel header switches docked and overlay. Docked stays open while you move between pages. Overlay closes when you navigate; reopen it and the conversation is there, with the card for the page you are on.</li>
<li>On the Inbox, "Group related items" regroups the list under the rank headings; "Undo grouping" is on the page and in the conversation.</li>
<li>"Snooze the drift item until Monday": type a reason, then Confirm. The item leaves the inbox and the settled line offers Undo. Cancel writes nothing.</li>
<li>"Show the deploy plan here": open "The raw change" and Approve enables. On photos, the rollback plan has no approve control.</li>
<li>On Coverage, "Where are the gaps in Restore-tested?" highlights three cells and filters the rows; Clear is on the page.</li>
<li>At 390 the sheet has a minimise button; a view action minimises it by itself, and the bar says what changed, with Undo.</li>
<li>Ctrl or Cmd+J opens and closes the panel; Ctrl or Cmd+K opens the command bar; a question typed there (anything ending in "?", or with no match) goes to the panel.</li>
<li>The fixture is placeholders only (<code>example.internal</code>, <code>vm-example-01</code>, <code>demo-operator</code>). Only <code>photos</code>, <code>plan-0041</code> and the Backups report have pages; other entity links do nothing.</li>
</ul>

<h2 id="open">Still open</h2>
<ul class="plain-list">
<li><b>The class of "starts a run".</b> Starting an agent run touches no external system itself, yet the run can propose plans and costs model time. The capabilities proposal's four classes do not place it. It is drawn with its own mark, as the operator said, and he judges it live: a record write (one confirm), a change (a plan), or a class of its own. See ${link("service-panel", '"Why is it slow?" on photos')}.</li>
</ul>

<h2 id="findings">What the mock-up still shows to be weak</h2>
<ul class="plain-list">
${read("src/findings.html")}
</ul>
${additions()}
</main>
<script>
${read("src/index.js")}
</script>
</body>
</html>
`;
}

writeFileSync(join(here, "hybrid.html"), hybridPage());
writeFileSync(join(here, "index.html"), indexPage());
console.log("wrote hybrid.html, index.html");
console.log(
  `diff removal contrast: light text ${contrast.light.delText}, mark ${contrast.light.delMark}, line/context ${contrast.light.delVsCtx}; dark text ${contrast.dark.delText}, mark ${contrast.dark.delMark}, line/context ${contrast.dark.delVsCtx}`,
);
