// Emits hybrid.html and index.html from src/. No dependencies.
// Run: node docs/design/product/round-2/build.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  assistantButton,
  chartBlock,
  contextTemplates,
  diagramBlock,
  HERE_META,
  hereSets,
  planStub,
  realmChip,
  tableBlock,
  turnTemplates,
} from "./src/assistant.mjs";
import * as F from "./src/fixture.mjs";
import { renderHybrid } from "./src/hybrid.mjs";
import { diffView, icon, pill } from "./src/parts.mjs";
import { shellIcons } from "./src/shell.mjs";
import { CHANGED, EXTRA, families, findState, PROPOSED } from "./src/states.mjs";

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
const tokenMap = (css) => Object.fromEntries([...css.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));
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
    "Interactive mock-up of a homelab control plane's proposed layout: an attention inbox, an estate tree with a coverage matrix and entity pages, and an assistant panel on the right of every page. It shows nine screens in light and dark, at desktop and phone width, with placeholder data only.",
  index:
    "Overview of the second design round for a homelab control plane's product layout. It explains the hybrid of an estate view and an attention inbox, the two choices still open (landing page and assistant panel behaviour), the fixes to earlier weak spots, and the proposed design-system additions.",
};

function hybridPage() {
  const css = ["base.css", "components.css", "b.css", "c.css", "hybrid.css"].map((f) => read(`src/${f}`)).join("\n");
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
${seg("theme", "Theme", [["light", "Light"], ["dark", "Dark"]])}
${seg("width", "Width", [["wide", "1440"], ["narrow", "390"]])}
${seg("landing", "Landing", [["inbox", "Inbox"], ["coverage", "Matrix"]])}
${seg("panel", "Assistant", [["closed", "Closed"], ["open", "Open"]])}
${seg("pv", "Panel", [["docked", "Docked"], ["overlay", "Overlay"]])}
${sel("pstate", "Panel shows", [["empty", "Empty"], ["streaming", "Streaming"], ["answered", "Answered"], ["stub", "Plan stub"], ["refusal", "Refusal"], ["offline", "Model unavailable"], ["custom", "Conversation", true]])}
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

const link = (frag, label, primary = false) => `<a${primary ? ' class="primary"' : ""} href="hybrid.html#${frag}" data-href="hybrid.html#${frag}">${label}</a>`;
const i = (n, cls = "") => Array.from({ length: n }, () => `<i${cls ? ` class="${cls}"` : ""}></i>`).join("");

const wire = (kind) => {
  const list = `<div class="w-list">${[3, 4, 1].map((n, g) => `<b></b>${Array.from({ length: n }, (_, k) => `<span${g === 0 && k === 1 ? ' class="sel"' : ""}>${i(1, "on")}${i(1)}</span>`).join("")}`).join("")}</div>`;
  const matrix = `<div class="w-matrix">${Array.from({ length: 6 }, (_, r) => `<i></i>${Array.from({ length: 8 }, (_, c) => `<i class="dot${(r * 3 + c * 5) % 9 === 0 ? " on" : ""}"></i>`).join("")}`).join("")}</div>`;
  const side = `<div class="w-side">${i(9)}</div>`;
  const pan = (cls) => `<div class="w-pan ${cls}">${i(1, "on")}${i(2)}<i class="gap"></i>${i(3)}<i class="field"></i></div>`;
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
  const WAS = { "Update:held": ["Pin", "pinned"] };
  const WHY = {
    "Backup:missing": "The archive box with a cross: there is no backup. Appears beside Plan pending in the tree, the matrix and the inbox.",
    "Coverage:gap": "An empty, dashed slot: the cover is not there. A square, so it cannot be read as the dashed circle.",
    "Proof age:none": "The family's shield, struck out: no proof exists. Sits with ShieldCheck and ShieldAlert.",
    "Drift:unchecked": "An eye, struck out: nobody has looked.",
    "Run:submitted": "A paper plane: sent, not yet picked up.",
    "Update:held": "Icon unchanged. Renamed from pinned (fix 8); the matrix column stays Image-pinned.",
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
  const hereOf = (k) => {
    const m = new RegExp(`<div class="here-set" data-here="${k}">[\\s\\S]*?</div>(?=\\n<div class="here-set"|$)`).exec(here);
    return m ? m[0] : "";
  };
  const chips = `<span class="scope-chip ctx-chip">${icon("bell")}<span class="cc-label">Inbox</span><button type="button" class="scope-x" aria-label="Remove Inbox from the context">${icon("close")}</button></span><span class="scope-chip ctx-chip" data-selection>${icon("link")}<span class="cc-label">item: Disk pressure on vm-example-03</span><button type="button" class="scope-x" aria-label="Remove the item from the context">${icon("close")}</button></span>${realmChip}`;
  return `<section class="additions" id="additions" aria-labelledby="additions-h">
<h2 id="additions-h">Design-system additions, updated</h2>
<p class="lede">Round 1's proposals with the round-2 changes, and the pieces the assistant panel needs. They are evaluated in the spec, not picked in this round. Every colour is an existing Signal token: <b>no token was added</b>, including for the diff.</p>

<h3 style="margin-top:20px">Fix 4: five states leave the dashed circle; fix 8: pinned becomes held</h3>
<p class="lede"><code>CircleDashed</code> stays on Plan pending, which is built. No two needs-action states that can share a view now share an icon. Still on the dashed circle, both built and neither a needs-action state: Step pending (neutral, pale, on the plan card) and the anonymous actor tag.</p>
<table class="plain changed"><thead><tr><th scope="col">Family</th><th scope="col">Round 1</th><th scope="col">Round 2</th><th scope="col">Icon</th><th scope="col">Why this one</th></tr></thead><tbody>${changedRows}</tbody></table>

<h3 style="margin-top:28px">Fix 5: a removed line in the diff</h3>
<p class="lede">The smallest change that worked: the removed line moves from <code>--bg-sunken</code> with <code>--fg-muted</code> to the neutral pill pair, <code>--pill-neutral-bg</code> with <code>--pill-neutral-fg</code>; its text is struck through; its gutter mark is in <code>--fg</code>. No red, no amber, no new token.</p>
<div class="diff-grid">${diffCell("light", "r1", "Round 1, light")}${diffCell("light", "", "Round 2, light")}${diffCell("dark", "r1", "Round 1, dark")}${diffCell("dark", "", "Round 2, dark")}</div>
<table class="plain"><thead><tr><th scope="col">Pair</th><th scope="col">Light</th><th scope="col">Dark</th><th scope="col">Needs</th></tr></thead><tbody>
<tr><th scope="row">Removed text on its line: <code>--pill-neutral-fg</code> on <code>--pill-neutral-bg</code></th><td class="mono">${c.light.delText}:1</td><td class="mono">${c.dark.delText}:1</td><td>4.5:1 text</td></tr>
<tr><th scope="row">Gutter mark: <code>--fg</code> on <code>--pill-neutral-bg</code></th><td class="mono">${c.light.delMark}:1</td><td class="mono">${c.dark.delMark}:1</td><td>4.5:1 text</td></tr>
<tr><th scope="row">Added text on its line: <code>--fg</code> on <code>--pill-ok-bg</code> (unchanged)</th><td class="mono">${c.light.addText}:1</td><td class="mono">${c.dark.addText}:1</td><td>4.5:1 text</td></tr>
<tr><th scope="row">Removed line against a context line: <code>--pill-neutral-bg</code> on <code>--bg-panel</code></th><td class="mono">${c.light.delVsCtx}:1</td><td class="mono">${c.dark.delVsCtx}:1</td><td>no rule; round 1 was ${c.light.r1VsCtx}:1 and ${c.dark.r1VsCtx}:1</td></tr>
</tbody></table>
<p class="lede">The fill alone is still a quiet difference (it is a pale neutral on purpose), so the strike-through and the gutter mark carry the line. Round 1's removed text was ${c.light.r1Text}:1 light and ${c.dark.r1Text}:1 dark.</p>

<h3 style="margin-top:28px">State families</h3>
<p class="lede">As proposed in round 1, with the changes above applied. Amber does not appear. Red appears on failed, on <code>expired</code> and on <code>down</code>.</p>
<div class="fam"><div class="fam-row head"><div>Family</div><div>Light</div><div>Dark</div></div>${famRows(PROPOSED)}${famRows(EXTRA, "needed by the matrix")}</div>

<h3 style="margin-top:28px">New in round 2</h3>
<p class="lede">Anatomy only. These follow the theme of this page: use the theme control at the top.</p>
<div class="comp-grid">
${comp("Count as text (fix 6)", "A count is plain text beside its label. The accessible name says what is counted: \"Inbox, 8 items need you\".", `<div class="comp-row demo-nav"><span class="demo-nav-a" aria-hidden="true">Inbox <span class="n mono">8</span></span><span class="demo-nav-a" aria-hidden="true">Plans <span class="n mono">2</span></span><span class="demo-nav-a" aria-hidden="true">Agents <span class="n mono">1</span></span><span class="muted">was: Inbox <span class="count">9</span></span></div>`)}
${comp("Inbox group heading (fix 3)", "Rank as a heading with a count. Text only: no new hue.", `<div class="inbox-group demo-group"><h2><span>Cannot wait <span class="n mono">3</span></span></h2></div><div class="inbox-group demo-group"><h2><span>This week <span class="n mono">4</span></span></h2></div><div class="inbox-group demo-group"><h2><span>When you can <span class="n mono">1</span></span></h2></div>`, "", true)}
${comp("Context chips", "What the panel can see: the view, then the selection. Each can be removed; \"whole realm\" is the fallback, dashed.", `<div class="comp-row">${chips}</div>`)}
${comp("Suggested prompt and tool chip", "A prompt says what it does when it is more than reading: changes this view, makes a plan, starts a run. A read-only tool has a plain eye.", `<div class="demo-here">${hereOf("service")}</div>`)}
${comp("Plan card stub", "A proposed change in a conversation. Title, target, state, and the link to the plan page, where approval stays.", planStub("plan-0045", "Restore test of photos into a scratch VM", "photos on vm-example-02 · not destructive"))}
${comp("View action line", "What the assistant did to the view itself, with its undo. Only for reversible view state.", `<p class="view-act demo-va">${icon("group")}<span><span class="strong">View changed.</span> The inbox is grouped by related entity.</span><button type="button" class="btn">${icon("undo")}Undo grouping</button></p>`)}
${comp("Answer block: table", "A typed figure: kind, title, body, caption, source, and \"Open in page\" where a page shows the same data.", tableBlock())}
${comp("Answer block: chart", "One series in the accent, the forecast dashed, the limit in neutral, the last value as text, the data behind a disclosure.", chartBlock())}
${comp("Answer block: diagram", "Nodes are entities with their state as a pill. The target carries the focus ring colour; an unaffected node is dashed.", diagramBlock(), "span")}
</div>
<p class="lede" style="margin-top:16px">Unchanged from round 1 and used as drawn there: blast radius list, sparkline, age meter, coverage cell, entity header, timeline row and incident group, tool-call row (now also collapsed to one line per turn in the panel). The panel button is ${assistantButton.replace(/ data-action="[^"]*"/, "").replace(/ aria-controls="[^"]*"/, "")}</p>
</section>`;
}

function indexPage() {
  const variant = (k, title, body, links) =>
    `<article class="opt">${wire(k)}<div class="body"><h3>${title}</h3>${body}<div class="links">${links}</div></div></article>`;
  const fixes = [
    ["No home for expiry in the matrix", "An Expiry column; the matrix is eight columns. With the panel docked the \"Needs you\" column folds under the service name. At 390 the matrix is a list of services with only their gaps.", link("coverage", "Matrix"), link("coverage-narrow", "Gaps list at 390")],
    ["One inbox item per decision", "\"Deploy media-server 1.43.0\" is one item; the update is its evidence. The investigator's plan belongs to its run. Eight items.", link("inbox-deploy", "The deploy item"), link("inbox-agent", "The run item")],
    ["Rank carried by order alone", "Three headings with a count: Cannot wait, This week, When you can. Text only.", link("inbox", "Inbox"), ""],
    ["Overloaded dashed circle", "Five states get their own icon; Plan pending keeps the dashed circle.", `<a href="#additions">The five icons</a>`, link("coverage", "In the matrix")],
    ["Diff removal hard to see", "Neutral pill pair, strike-through, gutter mark in full ink. No new token.", link("inbox-drift", "Drift diff"), link("plan-dark", "Plan diff, dark")],
    ["Count badges", "\"Inbox 8\": plain text, with an accessible name that says what is counted.", link("inbox", "Top bar"), link("inbox-narrow", "Tab bar at 390")],
    ["Tabs scroll sideways at 390", "A menu button that shows the current tab.", link("service-narrow", "photos at 390"), ""],
    ["\"pinned\" used twice", "The Update state is \"held\"; the column stays Image-pinned.", link("inbox", "Quiet panel, Updates line"), ""],
  ]
    .map(([weak, fix, a, b], n) => `<tr><th scope="row">${n + 1}. ${weak}</th><td>${fix}</td><td class="nowrap">${a}${b ? `<br>${b}` : ""}</td></tr>`)
    .join("");
  const screens = [
    ["Inbox, nothing selected", "inbox", "inbox-panel-answered", "Summary, cited"],
    ["Inbox, incident selected", "inbox-incident", "inbox-incident-panel-answered", "Chart block"],
    ["Estate: coverage matrix", "coverage", "coverage-panel-answered", "Cited answer"],
    ["Service page, Overview", "service", "service-panel-answered", "Table block"],
    ["Service page, Backups tab", "service-backups", "service-backups-panel-stub", "Plan stub"],
    ["Backups report", "backups", "backups-panel-stub", "Two plan stubs"],
    ["Plan plan-0041", "plan", "plan-panel-answered", "Diagram block"],
    ["Timeline", "timeline", "timeline-panel-answered", "Cited answer"],
    ["Agent run", "run", "run-panel-answered", "Cited answer"],
    ["Ask, full screen", "ask", "", ""],
  ]
    .map(
      ([name, f, p, what], n) =>
        `<tr><th scope="row">${n + 1}. ${name}</th><td>${link(f, "Open")}</td><td>${p ? `${link(`${f}-panel`, "Empty")} · ${link(p, what)}` : "The panel is this screen"}</td><td>${link(`${f}-narrow`, "390")}${p ? ` · ${link(`${p}-narrow`, "390 with the sheet")}` : ""}</td></tr>`,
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

<h2>What changed since round 1</h2>
<ul class="plain-list">
<li><b>One product, not three.</b> The top bar is Inbox, Estate, Plans, Timeline, Agents. Audit, Policy, Secrets, Agent keys and Settings are in the user menu. The estate tree shows on the Estate pages only; the Inbox, Plans, Timeline and Agents use the full width.</li>
<li><b>The Inbox is B's, regrouped.</b> Eight items, one per decision, under three headings. Its Quiet panel links every report.</li>
<li><b>Estate is C's.</b> The coverage matrix, now with an Expiry column, is the Estate page. A column heading opens its report; the same six reports are in the command bar and in the Inbox's Quiet panel.</li>
<li><b>The assistant is a panel.</b> It opens from the Assistant button, Ctrl or Cmd+J, any "Ask about this", or a question typed in the command bar. The command bar no longer shows answers: it goes, runs, and hands questions over.</li>
<li><b>Ask stays, full screen.</b> It is not a top bar link. "Open in Ask" in the panel opens the same conversation there, and the History rail lists it with the context it began in.</li>
<li><b>Approval is in one place.</b> The inbox's deploy item shows the evidence and links to the plan page; the panel shows plan stubs that link to the plan page. Nothing approves from the inbox or the panel.</li>
</ul>

<h2>Choice 1: where the operator lands</h2>
<section class="opts two" aria-label="Landing variants">
${variant("inbox", "Inbox (drawn as the default)", `<p><b>For.</b> The first screen answers "what needs me" and each item carries its proof and its action. Nothing to scan.</p><p><b>Against.</b> What is fine is one panel of counts; trust rests on the ranking. The estate is a click away.</p><p><b>In the mock-up.</b> With nothing selected, more than half of the screen is the Quiet panel: calm, and a little empty.</p>`, `${link("inbox", "Open with the Inbox first", true)}${link("inbox-narrow", "Narrow")}`)}
${variant("matrix", "Coverage matrix", `<p><b>For.</b> The whole estate and every gap on one screen; the tree is there from the first second. Closest to C as picked.</p><p><b>Against.</b> The operator reads 56 cells to find what the Inbox says in eight lines, and the three items that cannot wait look like any other flag. At 390 the landing page is a gaps list, which is a second, weaker inbox.</p><p><b>In the mock-up.</b> The nav order follows the landing page; nothing else changes.</p>`, `${link("coverage-homecoverage", "Open with the matrix first", true)}${link("coverage-homecoverage-narrow", "Narrow")}`)}
</section>

<h2>Choice 2: how the assistant panel behaves</h2>
<section class="opts two" aria-label="Panel variants">
${variant("docked", "Docked (drawn as the default)", `<p><b>For.</b> It pushes the page, so nothing is covered, and it stays open while the operator moves: the context chips follow, and the conversation says "Now looking at". A question can span several pages.</p><p><b>Against.</b> It takes 420 px. On the Estate pages at 1440 the page keeps 744 px: the matrix drops its "Needs you" column and the service page goes to one column. Under about 1280 the tree collapses to icons, which say little.</p>`, `${link("service-panel-answered", "Docked on photos", true)}${link("coverage-panel", "On the matrix")}`)}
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
<p class="lede">Panel states, on the photos page: ${link("service-panel", "empty")}, ${link("service-panel-streaming", "streaming")}, ${link("service-panel-answered", "answered with a table")}, ${link("service-panel-stub", "a proposed plan")}, ${link("service-panel-refusal", "a refusal")}, ${link("service-panel-offline", "model unavailable")}. The view action: ${link("inbox-panel-in2-grouped", "the inbox, grouped by the assistant")}. Continuity: ${link("ask", "the incident conversation on Ask")}, and ${link("plan-panel-sv3", "a conversation from photos, carried to the plan page")}.</p>

<h2>Driving the page</h2>
<p class="lede">The strip above the mock-up sets the screen, theme, width, landing page, panel variant, whether the panel is open, and what it shows. All of it is in the URL fragment as hyphen-joined words, for example <code>hybrid.html#service-backups-panel-answered-overlay-dark-narrow</code>; there is no query string.</p>
<ul class="plain-list">
<li>Click a suggested prompt in the panel: it answers after a moment with that view's canned turn. A typed question plays the view's first answer. "3 tool calls" expands.</li>
<li>On the Inbox, "Group related items" regroups the list; "Undo grouping" is on the page and in the conversation.</li>
<li>Ctrl or Cmd+J opens and closes the panel; Ctrl or Cmd+K opens the command bar; a question typed there (anything ending in "?", or with no match) goes to the panel.</li>
<li>With the panel docked, move to another page: the chips change and the conversation marks it. With overlay, the panel closes.</li>
<li>The fixture is placeholders only (<code>example.internal</code>, <code>vm-example-01</code>, <code>demo-operator</code>). Only <code>photos</code>, <code>plan-0041</code> and the Backups report have pages; other entity links do nothing.</li>
</ul>

<h2>What the mock-up showed</h2>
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
console.log(`diff removal contrast: light text ${contrast.light.delText}, mark ${contrast.light.delMark}, line/context ${contrast.light.delVsCtx}; dark text ${contrast.dark.delText}, mark ${contrast.dark.delMark}, line/context ${contrast.dark.delVsCtx}`);
