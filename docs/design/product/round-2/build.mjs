// Emits hybrid.html and index.html from src/. No dependencies.
// Run: node docs/design/product/round-2/build.mjs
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
    "Interactive mock-up of a homelab control plane's proposed layout: an attention inbox, an estate tree with a coverage matrix and entity pages, and an assistant panel on the right of every page that shows its tools, confirms record writes and shows plans in the conversation. Nine screens in light and dark, at desktop and phone width, with placeholder data only.",
  index:
    "Overview of the second design round for a homelab control plane's product layout. It explains the hybrid of an estate view and an attention inbox, how the assistant panel follows the proposed capabilities design, how backups follow what is built, the decisions still open, the fixes to earlier weak spots, and the proposed design-system additions.",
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
<title>infra-plane · product · round 2 · the hybrid</title>
<meta name="claude:search" content="${SEARCH.hybrid}">
<script>${read("src/head.js")}</script>
<style>
${tokens}

${css}
</style>
</head>
<body>
<div class="round-controls" role="group" aria-label="Mock-up controls (not part of the design)">
<span class="rc-title">Round 2: the hybrid</span>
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
  ["w820", "820"],
  ["narrow", "390"],
])}
${seg("landing", "Landing", [
  ["inbox", "Inbox"],
  ["coverage", "Matrix"],
])}
${seg("panel", "Assistant", [
  ["closed", "Closed"],
  ["open", "Open"],
])}
${seg("pv", "Panel", [
  ["docked", "Docked"],
  ["overlay", "Overlay"],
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
<nav class="rc-links" aria-label="Round 2 pages"><a href="index.html">Overview</a></nav>
</div>
<div class="stage"><div class="frame" data-slot="mockup">
${renderHybrid()}
</div></div>
<template id="ic-sun">${shellIcons.sun}</template>
<template id="ic-moon">${shellIcons.moon}</template>
<template id="ctx-realm">${realmChip}</template>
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
const i = (n, cls = "") =>
  Array.from({ length: n }, () => `<i${cls ? ` class="${cls}"` : ""}></i>`).join("");

const wire = (kind) => {
  const list = `<div class="w-list">${[3, 4, 1].map((n, g) => `<b></b>${Array.from({ length: n }, (_, k) => `<span${g === 0 && k === 1 ? ' class="sel"' : ""}>${i(1, "on")}${i(1)}</span>`).join("")}`).join("")}</div>`;
  const matrix = `<div class="w-matrix">${Array.from({ length: 6 }, (_, r) => `<i></i>${Array.from({ length: 8 }, (_, c) => `<i class="dot${(r * 3 + c * 5) % 9 === 0 ? " on" : ""}"></i>`).join("")}`).join("")}</div>`;
  const side = `<div class="w-side">${i(9)}</div>`;
  const pan = (cls) =>
    `<div class="w-pan ${cls}">${i(1, "on")}${i(2)}<i class="gap"></i>${i(3)}<i class="field"></i></div>`;
  const body = {
    inbox: `${list}<div class="w-detail"><div class="w-panel">${i(4)}</div><div class="w-panel">${i(1, "on")}${i(2)}</div></div>`,
    matrix: `${side}${matrix}`,
    docked: `${side}${matrix}${pan("docked")}`,
    overlay: `${side}${matrix}${pan("overlay")}`,
  }[kind];
  return `<div class="wire wire-h wire-${kind}" aria-hidden="true"><div class="wire-frame"><div class="w-bar">${i(1)}<i class="field"></i>${i(5)}<i class="on"></i></div><div class="w-body">${body}</div></div></div>`;
};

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
  const chips = `<div class="prompt demo-prompt"><div class="prompt-field"><div class="ctx-chips"><span class="scope-chip ctx-chip">${icon("bell")}<span class="cc-label">Inbox</span><button type="button" class="scope-x" aria-label="Remove Inbox from the context">${icon("close")}</button></span><span class="scope-chip ctx-chip" data-selection>${icon("link")}<span class="cc-label">item: Disk pressure on vm-example-03</span><button type="button" class="scope-x" aria-label="Remove the item from the context">${icon("close")}</button></span></div><textarea rows="2" aria-label="Prompt (not live on this page)" placeholder="Ask about the incident"></textarea></div></div>`;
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
<h2 id="additions-h">Design-system additions, updated</h2>
<p class="lede">Round 1's proposals with the round-2 changes, the pieces the assistant panel needs, and what the alignment pass took out because it is now built. They are evaluated in the spec, not picked in this round. Every colour is an existing Signal token. The only tokens proposed are three chart tokens, each an alias of an existing value.</p>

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
${comp("Context chip, in the prompt field", 'What the turn can see, as ids: the view, then the selection. Each is removable where the question is typed; "whole realm" is the fallback, dashed.', chips)}
${comp("Suggestion chip", 'A starter prompt from the view\'s profile. It carries the effect mark when it is more than reading: this view, asks first, makes a plan. "Starts a run" is kept and is not yet a class.', `<div class="demo-here">${hereOf("inbox")}</div>`)}
${comp("Effect marks", "Four classes. Read has no mark.", `<div class="comp-row"><span class="muted">read: no mark</span>${fxMark("ui")}${fxMark("record")}${fxMark("change")}${fxMark("run")}</div>`)}
${comp('"Tools here"', "The view's tools first, the base set after, each with its effect class. The plan kinds a view may propose sit on plan_change.", `<div class="demo-here">${hereOf("service", tools)}</div>`)}
${comp("Tool row", "Round 1's tool-call row, renamed. Number, effect, capability id, arguments, time, result, raw result. A turn's rows are its steps block, folded to one line.", `<ol class="tools">${demoCalls.map((x, n) => toolRow(x, n)).join("")}</ol>`, "", true)}
${comp("Confirmation", 'A record write asks first: what is written, every record, a reason, Confirm and Cancel. Then one settled line with the operator\'s tag, "via assistant", and Undo while it can be undone.', `${confirmation()}<p class="cf-settled demo-settled" style="display:flex;margin-top:8px">${icon("check")}<span>${actor(["operator", F.OPERATOR, "assistant"])} snoozed 1 item until Monday 09:00. The reason is in the audit log.</span><button type="button" class="btn">${icon("undo")}Undo</button></p>`)}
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
<p class="lede" style="margin-top:16px">Unchanged from round 1 and used as drawn there: blast radius list, coverage cell, entity header, timeline row and incident group. Dropped in this pass: Sparkline, Age meter, the Backup and Proof age families, the plan card stub. The panel button is ${assistantButton.replace(/ data-action="[^"]*"/, "").replace(/ aria-controls="[^"]*"/, "")}</p>
</section>`;
}

function indexPage() {
  const variant = (k, title, body, links) =>
    `<article class="opt">${wire(k)}<div class="body"><h3>${title}</h3>${body}<div class="links">${links}</div></div></article>`;
  const fixes = [
    [
      "No home for expiry in the matrix",
      'An Expiry column; the matrix is eight columns. With the panel docked the "Needs you" column folds under the service name. At 390 the matrix is a list of services with only their gaps.',
      link("coverage", "Matrix"),
      link("coverage-narrow", "Gaps list at 390"),
    ],
    [
      "One inbox item per decision",
      '"Deploy media-server 1.43.0" is one item; the update is its evidence. The investigator\'s plan belongs to its run. Eight items.',
      link("inbox-deploy", "The deploy item"),
      link("inbox-agent", "The run item"),
    ],
    [
      "Rank carried by order alone",
      "Three headings with a count: Cannot wait, This week, When you can. Text only.",
      link("inbox", "Inbox"),
      "",
    ],
    [
      "Overloaded dashed circle",
      "Coverage gap, Drift unchecked and Run submitted get their own icon; Plan pending keeps the dashed circle. Backup missing and Proof none are replaced by the built flags.",
      `<a href="#additions">The icons</a>`,
      link("coverage", "In the matrix"),
    ],
    [
      "Diff removal hard to see",
      "Neutral pill pair, strike-through, gutter mark in full ink. No new token.",
      link("inbox-drift", "Drift diff"),
      link("plan-dark", "Plan diff, dark"),
    ],
    [
      "Count badges",
      '"Inbox 8": plain text, with an accessible name that says what is counted.',
      link("inbox", "Top bar"),
      link("inbox-narrow", "Tab bar at 390"),
    ],
    [
      "Tabs scroll sideways at 390",
      "A menu button that shows the current tab.",
      link("service-narrow", "photos at 390"),
      "",
    ],
    [
      '"pinned" used twice',
      'The Update state is "held"; the column stays Image-pinned.',
      link("inbox", "Quiet panel, Updates line"),
      "",
    ],
  ]
    .map(
      ([weak, fix, a, b], n) =>
        `<tr><th scope="row">${n + 1}. ${weak}</th><td>${fix}</td><td class="nowrap">${a}${b ? `<br>${b}` : ""}</td></tr>`,
    )
    .join("");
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
        `<tr><th scope="row">${n + 1}. ${name}</th><td>${link(f, "Open")}</td><td>${p ? `${link(`${f}-panel`, "Empty")} · ${link(p, what)}` : "The panel is this screen"}</td><td>${link(`${f}-narrow`, "390")}${p ? ` · ${link(`${p}-narrow`, "390 with the sheet")}` : ""}</td></tr>`,
    )
    .join("");
  const passRows = [
    [
      "One assist profile per view",
      'Each view\'s panel content comes from one profile object in the fixture: id, context ids, tools, intents, suggestions, preamble. The panel shows it under "Tools here".',
      link("service-panel", "Tools here, on photos"),
    ],
    [
      "Four effect classes",
      'read (no mark), ui ("this view"), record ("asks first"), change ("makes a plan") replace the first build\'s tool kinds. Tool names are capability ids.',
      link("inbox-panel", "The Inbox's suggestions"),
    ],
    [
      "Record writes confirm in chat",
      '"Snooze the drift item until Monday" is a Confirmation block, not a plan: the record, a reason, Confirm, Cancel, then a settled line with Undo.',
      link("inbox-panel-in3", "The confirmation"),
    ],
    [
      "Changes show the plan block in chat",
      "The plan card in one column. plan-0041 can be approved in chat once its raw change has been opened; the rollback of vm-example-02 is destructive and cannot.",
      `${link("inbox-panel-stub", "plan-0041 on the Inbox")}<br>${link("service-panel-stub", "The destructive plan")}`,
    ],
    [
      "Display blocks by phase",
      'table, entity, log, plan and steps are the normal case; chart, diff, diagram and stat are phase 2. Each has a citation, "Open full size" and a cap line when cut.',
      `${link("coverage-panel-cv2", "Entity pair")}<br>${link("run-panel-rn3", "Log block, capped")}<br>${link("inbox-panel-answered", "Stat block")}`,
    ],
    [
      "Context chip in the prompt field",
      'The chips moved from the panel header into the input, removable there. "Now looking at" stays in the conversation.',
      link("inbox-incident-panel", "With a selection"),
    ],
    [
      "UI intents",
      'Coverage highlights the gaps in Restore-tested and filters the rows, with Clear on the page. On photos, "Show the last 5 backups" switches to the Backups tab.',
      `${link("coverage-panel-answered-highlight", "Highlight and filter")}<br>${link("service-backups-panel-answered", "Tab switch")}`,
    ],
    [
      "Tool results are cited evidence",
      "A citation chip's card names the capability, the target and its age. The sources line lists live sources beside documents.",
      link("inbox-panel-answered", "Open a chip"),
    ],
    [
      "Audit: via assistant",
      'What the assistant did for the operator carries the operator\'s tag with "via assistant".',
      `${link("timeline", "Timeline, 13:52")}<br>${link("inbox-panel-in3-confirmed", "Settled line")}`,
    ],
    [
      "Backups are the built screens",
      "The Backups report is the built /backups page and the Backups tab is the built subject page, inside this shell. Inbox items use the built flag labels.",
      `${link("backups", "Backups")}<br>${link("service-backups", "photos, Backups tab")}`,
    ],
    [
      "Docked panel hides the tree under 1600",
      "The tree is hidden, not reduced to icons; a Tree button beside the breadcrumb opens it as a drawer. From 1600 both show.",
      `${link("coverage-panel", "At 1440")}<br>${link("coverage-panel-w1600", "At 1600")}`,
    ],
    [
      "Grouping keeps the rank headings",
      "A group sits under the heading of its most urgent item and says how many items it holds.",
      link("inbox-panel-in2-grouped", "Grouped inbox"),
    ],
    [
      "The sheet can be minimised at 390",
      "A bar above the tab bar. A view action minimises the sheet by itself and the bar says what changed, with Undo. Navigation minimises it too.",
      `${link("inbox-panel-min-narrow", "The bar")}<br>${link("inbox-panel-in2-grouped-min-narrow", "After a view action")}`,
    ],
    [
      "Coverage gap icon",
      "SquareDashed is replaced by SquareX.",
      `<a href="#additions">The icon</a>`,
    ],
  ]
    .map(
      ([t, b, l]) => `<tr><th scope="row">${t}</th><td>${b}</td><td class="nowrap">${l}</td></tr>`,
    )
    .join("");
  const decisions = [
    [
      "1",
      "How the assistant writes infra-plane's own records",
      "One confirm in chat (proposal's recommendation).",
      "Drawn as recommended.",
      link("inbox-panel-in3", "Confirmation"),
    ],
    [
      "2",
      "What a profile does to tools",
      "Prioritise reads, restrict writes to the view.",
      "Drawn: every view lists the base reads; the plan page declares no write.",
      link("plan-panel", "Tools here on a plan"),
    ],
    [
      "3",
      "The NAS adapter",
      "In-process, read-only, behind a Storage port.",
      "Not drawn. No screen in this round reads the NAS; the share is one row of the tree.",
      "",
    ],
    [
      "4",
      "Diagrams in chat",
      "Structured graphs, not model-written Mermaid.",
      "Drawn as a structured graph.",
      link("plan-panel-answered", "Diagram block"),
    ],
    [
      "5",
      "Pass-through MCP tools",
      "After the auth gateway (TASK-73).",
      'Not drawn. No ext.* tool appears in any "Tools here".',
      "",
    ],
    [
      "6",
      "Approval in chat",
      "The proposal puts the plan card with the approve guard in chat. The round-2 brief kept approval on the plan page so the raw change is always in view (TASK-86).",
      "Drawn as a reconciliation: a non-destructive plan is approvable in the block once its raw change has been opened; a destructive plan shows the amber band and no approve control. The alternatives are approval only on the plan page, or in chat for both.",
      `${link("inbox-panel-stub", "Non-destructive")}<br>${link("service-panel-stub", "Destructive")}`,
    ],
    [
      "7",
      "Starting an agent run",
      "The proposal's four classes do not place it. It touches no external system itself, yet the run can propose plans and costs model time.",
      'Drawn as a fifth mark, "starts a run", unclassified. For TASK-89: is it a record write (one confirm), a change (a plan), or its own class?',
      link("service-panel", '"Why is it slow?"'),
    ],
    [
      "8",
      "Landing page",
      "Inbox (the default) or the coverage matrix.",
      "Both drawn; see Choice 1.",
      link("coverage-homecoverage", "Matrix first"),
    ],
    [
      "9",
      "Docked or overlay",
      "Docked (the default) or overlay.",
      "Both drawn; see Choice 2. Docked now hides the tree under 1600 px.",
      link("service-panel-answered-overlay", "Overlay"),
    ],
  ]
    .map(
      ([n, d, r, how, l]) =>
        `<tr><th scope="row">${n}. ${d}</th><td>${r}</td><td>${how}</td><td class="nowrap">${l}</td></tr>`,
    )
    .join("");
  const cards = [
    [
      "TASK-90",
      "Capability registry, MCP generated from it",
      'The capability ids in "Tools here", in every tool row and on the agent run page (one set of names for chat and MCP); the effect class on each.',
    ],
    [
      "TASK-91",
      "Chat tool loop over read capabilities",
      'The steps line of a turn and its tool rows; citation cards that name capability, target and age; "Live" in the sources line; the refusal for a secret\'s value.',
    ],
    [
      "TASK-92",
      "Display blocks, phase 1",
      'table, entity, log, plan (its display) and steps; the cap line; "Open full size"; the one-column layouts.',
    ],
    [
      "TASK-93",
      "Plans and record writes in chat",
      'The Confirmation block and its settled line with Undo; the plan block\'s approve guard and the destructive band; "via assistant" on the Timeline.',
    ],
    [
      "TASK-94",
      "Assist profiles and UI intents",
      'One profile per view in the fixture; "Tools here"; suggestion chips; the context chip in the prompt field; the intents (group, highlight and filter, tab switch, timeline filter) with their undo on the page; the minimised sheet\'s "what changed" bar.',
    ],
    ["TASK-95", "Display blocks, phase 2", "chart, diff, diagram, stat; the three chart tokens."],
    [
      "TASK-46",
      "Entity pages and the coverage matrix",
      "The estate tree and its drawer, the entity page with tabs, the matrix and its narrow gaps list, how the Backed up and Restore-tested cells map to the built states, the reports.",
    ],
    [
      "TASK-86",
      "Approval screens that show the raw change",
      "The plan page; the rule that a plan block's Approve needs the raw change opened; no approval of a destructive plan in chat.",
    ],
    [
      "TASK-39 (built)",
      "Backup proof",
      "The Backups page and the Backups tab are drawn from the built routes and components, not proposed.",
    ],
    [
      "TASK-64",
      "Snapshot delete and the risky-action guard",
      "The plan page's snapshot guard, as drawn before; the rollback plan in chat rests on built snapshots.",
    ],
  ]
    .map(
      ([t, n, e]) => `<tr><th scope="row" class="nowrap">${t}</th><td>${n}</td><td>${e}</td></tr>`,
    )
    .join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>infra-plane · product · round 2 overview</title>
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
<h1>Product · design round 2</h1>
<p class="lede">TASK-96. Round 1 ended with the pick: <b>C, Estate, as the base, with B's Inbox as the queue</b>, and the idea of the assistant as a right-side panel on any page. This round draws that one design, <a href="hybrid.html#inbox" data-href="hybrid.html#inbox">the hybrid</a>, to be confirmed or changed. Two things in it are switchable because they are the operator's call: the landing page and how the panel behaves. The choice goes into <code>docs/decisions/task-96-product-ia.md</code>.</p>
</div>
<div class="rc-group"><span class="rc-label" id="th-l">Theme</span><div class="seg" role="group" aria-labelledby="th-l"><button type="button" data-theme-set="light" aria-pressed="true">Light</button><button type="button" data-theme-set="dark" aria-pressed="false">Dark</button></div></div></div>

<h2 id="pass">What changed in this pass</h2>
<p class="lede">Written after the first round-2 build and before the round was shown (<code>AMENDMENT.md</code>). Two things reached <code>main</code> that the design must stand on: the <b>assistant capabilities proposal</b> (<code>docs/design/assistant/capabilities.md</code>, not ratified; TASK-89 decides it), and <b>backup proof, now built</b> (TASK-39). The panel is redrawn to follow the first, as proposed; the backup screens are redrawn from the second; and four weak spots of the first build are fixed.</p>
<table class="plain">
<thead><tr><th scope="col">Change</th><th scope="col">What is drawn</th><th scope="col">Where to look</th></tr></thead>
<tbody>${passRows}</tbody>
</table>

<h2 id="decisions">Open decisions</h2>
<p class="lede">The mock-up draws a position on each so it can be judged. It settles none of them. Decisions 1 to 5 are the capabilities proposal's own; 6 and 7 came out of drawing it; 8 and 9 are this round's two choices.</p>
<table class="plain decisions">
<thead><tr><th scope="col">Decision</th><th scope="col">Recommendation or options</th><th scope="col">How it is drawn</th><th scope="col">Where</th></tr></thead>
<tbody>${decisions}</tbody>
</table>

<h2 id="cards">Which roadmap card each drawn element belongs to</h2>
<table class="plain">
<thead><tr><th scope="col">Card</th><th scope="col">Is</th><th scope="col">Drawn here</th></tr></thead>
<tbody>${cards}</tbody>
</table>

<h2>What changed since round 1</h2>
<ul class="plain-list">
<li><b>One product, not three.</b> The top bar is Inbox, Estate, Plans, Timeline, Agents. Audit, Policy, Secrets, Agent keys and Settings are in the user menu. The estate tree shows on the Estate pages only; the Inbox, Plans, Timeline and Agents use the full width.</li>
<li><b>The Inbox is B's, regrouped.</b> Eight items, one per decision, under three headings. Its Quiet panel links every report.</li>
<li><b>Estate is C's.</b> The coverage matrix, now with an Expiry column, is the Estate page. A column heading opens its report; the same six reports are in the command bar and in the Inbox's Quiet panel.</li>
<li><b>The assistant is a panel.</b> It opens from the Assistant button, Ctrl or Cmd+J, any "Ask about this", or a question typed in the command bar. The command bar no longer shows answers: it goes, runs, and hands questions over.</li>
<li><b>Ask stays, full screen.</b> It is not a top bar link. "Open in Ask" in the panel opens the same conversation there, and the History rail lists it with the context it began in.</li>
<li><b>Approval is on the plan page, and for a non-destructive plan also in chat.</b> The inbox's deploy item shows the evidence and links to the plan page. The panel shows the plan block: approvable once its raw change has been opened, never for a destructive plan. This is open decision 6.</li>
</ul>

<h2>Choice 1: where the operator lands</h2>
<section class="opts two" aria-label="Landing variants">
${variant("inbox", "Inbox (drawn as the default)", `<p><b>For.</b> The first screen answers "what needs me" and each item carries its proof and its action. Nothing to scan.</p><p><b>Against.</b> What is fine is one panel of counts; trust rests on the ranking. The estate is a click away.</p><p><b>In the mock-up.</b> With nothing selected, more than half of the screen is the Quiet panel: calm, and a little empty.</p>`, `${link("inbox", "Open with the Inbox first", true)}${link("inbox-narrow", "Narrow")}`)}
${variant("matrix", "Coverage matrix", `<p><b>For.</b> The whole estate and every gap on one screen; the tree is there from the first second. Closest to C as picked.</p><p><b>Against.</b> The operator reads 56 cells to find what the Inbox says in eight lines, and the three items that cannot wait look like any other flag. At 390 the landing page is a gaps list, which is a second, weaker inbox.</p><p><b>In the mock-up.</b> The nav order follows the landing page; nothing else changes.</p>`, `${link("coverage-homecoverage", "Open with the matrix first", true)}${link("coverage-homecoverage-narrow", "Narrow")}`)}
</section>

<h2>Choice 2: how the assistant panel behaves</h2>
<section class="opts two" aria-label="Panel variants">
${variant("docked", "Docked (drawn as the default)", `<p><b>For.</b> It pushes the page, so nothing is covered, and it stays open while the operator moves: the context chips follow, and the conversation says "Now looking at". A question can span several pages.</p><p><b>Against.</b> It takes 420 px. Under 1600 px it costs the Estate pages their tree: the tree is hidden and opens as a drawer from a Tree button beside the breadcrumb. From 1600 px the tree, the page and the panel all show.</p>`, `${link("service-panel-answered", "Docked on photos", true)}${link("coverage-panel", "On the matrix")}`)}
${variant("overlay", "Overlay", `<p><b>For.</b> The page keeps its full layout; the panel is a quick aside. Simpler to build: no reflow, no squeezed states.</p><p><b>Against.</b> It covers the right 420 px, which on the Inbox is half of the evidence and on a plan is the blast radius. It closes on navigation, so "Open in page" from a block closes the panel that showed the block.</p>`, `${link("service-panel-answered-overlay", "Overlay on photos", true)}${link("coverage-panel-overlay", "On the matrix")}`)}
</section>
<p class="lede">The drawings are schematics. On a narrow screen both variants are the same full-height sheet.</p>

<h2>The round-1 weak spots, and the fix drawn for each</h2>
<table class="plain">
<thead><tr><th scope="col">Weak spot</th><th scope="col">Fix</th><th scope="col">Where to look</th></tr></thead>
<tbody>${fixes}</tbody>
</table>

<h2>The screens</h2>
<table class="plain">
<thead><tr><th scope="col">Screen</th><th scope="col">Panel closed</th><th scope="col">Panel open</th><th scope="col">Narrow</th></tr></thead>
<tbody>${screens}</tbody>
</table>
<p class="lede">Panel states, on the photos page: ${link("service-panel", "empty")}, ${link("service-panel-streaming", "streaming")}, ${link("service-backups-panel-answered", "answered with a table")}, ${link("service-panel-stub", "a destructive plan")}, ${link("service-panel-refusal", "a refusal")}, ${link("service-panel-offline", "model unavailable")}. View actions: ${link("inbox-panel-in2-grouped", "the inbox, grouped")}, ${link("coverage-panel-answered-highlight", "the matrix, highlighted and filtered")}, ${link("timeline-panel-tl2-filtered", "the timeline, filtered")}. Continuity: ${link("ask", "the incident conversation on Ask")}, and ${link("plan-panel-sv1", "a conversation from photos, carried to the plan page")}. Widths: ${link("coverage-panel-w1600", "1600 docked, tree and panel")}, ${link("coverage-panel-w1280", "1280 docked, tree as a drawer")}, ${link("inbox-panel-answered-w820", "820")}.</p>

<h2>Driving the page</h2>
<p class="lede">The strip above the mock-up sets the screen, theme, width (1600, 1440, 1280, 820, 390), landing page, panel variant, whether the panel is open, and what it shows. All of it is in the URL fragment as hyphen-joined words, for example <code>hybrid.html#service-backups-panel-answered-overlay-dark-narrow</code>; there is no query string.</p>
<ul class="plain-list">
<li>Click a suggested prompt in the panel: it answers after a moment with that view's canned turn. A typed question plays the view's first answer. "3 tool calls" expands. "Tools here" lists the view's tools and the base set.</li>
<li>On the Inbox, "Group related items" regroups the list under the rank headings; "Undo grouping" is on the page and in the conversation.</li>
<li>"Snooze the drift item until Monday": type a reason, then Confirm. The item leaves the inbox and the settled line offers Undo. Cancel writes nothing.</li>
<li>"Show the deploy plan here": open "The raw change" and Approve enables. On photos, the rollback plan has no approve control.</li>
<li>On Coverage, "Where are the gaps in Restore-tested?" highlights three cells and filters the rows; Clear is on the page.</li>
<li>At 390 the sheet has a minimise button; a view action minimises it by itself, and the bar says what changed, with Undo.</li>
<li>Ctrl or Cmd+J opens and closes the panel; Ctrl or Cmd+K opens the command bar; a question typed there (anything ending in "?", or with no match) goes to the panel.</li>
<li>With the panel docked, move to another page: the chips change and the conversation marks it. With overlay, the panel closes.</li>
<li>The fixture is placeholders only (<code>example.internal</code>, <code>vm-example-01</code>, <code>demo-operator</code>). Only <code>photos</code>, <code>plan-0041</code> and the Backups report have pages; other entity links do nothing.</li>
</ul>

<h2 id="findings">What the mock-up showed</h2>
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
