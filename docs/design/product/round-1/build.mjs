// Emits option-a.html, option-b.html, option-c.html and index.html from src/.
// No dependencies. Run: node docs/design/product/round-1/build.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as F from "./src/fixture.mjs";
import { renderA } from "./src/option-a.mjs";
import { renderB } from "./src/option-b.mjs";
import { renderC } from "./src/option-c.mjs";
import {
  ageMeter,
  blastList,
  diffView,
  entityHeader,
  flag,
  icon,
  inert,
  pill,
  sparkline,
  timelineList,
  toolRow,
} from "./src/parts.mjs";
import { shellIcons } from "./src/shell.mjs";
import { EXTRA, families, PROPOSED } from "./src/states.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, p), "utf8");

// The real Signal tokens, copied verbatim from the UI package: space tokens, light and dark blocks.
const tokensSrc = readFileSync(join(here, "../../../../packages/ui/src/styles/tokens.css"), "utf8");
const block = (re) => {
  const m = re.exec(tokensSrc);
  if (!m) throw new Error(`token block not found: ${re}`);
  return m[0];
};
const tokens = [
  block(/^:root \{[\s\S]*?^\}/m),
  block(/^:root:not\(\[data-theme\]\),\n\[data-theme="light"\] \{[\s\S]*?^\}/m),
  block(/^\[data-theme="dark"\] \{[\s\S]*?^\}/m),
].join("\n\n");

const OPTIONS = {
  a: { file: "option-a.html", name: "Console", letter: "A", render: renderA },
  b: { file: "option-b.html", name: "Inbox", letter: "B", render: renderB },
  c: { file: "option-c.html", name: "Estate", letter: "C", render: renderC },
};

const seg = (name, items) =>
  `<div class="rc-group"><span class="rc-label" id="rc-${name}">${name[0].toUpperCase()}${name.slice(1)}</span><div class="seg" role="group" aria-labelledby="rc-${name}">${items.map(([v, l]) => `<button type="button" data-set="${name}:${v}" aria-pressed="false">${l}</button>`).join("")}</div></div>`;

function optionPage(key) {
  const o = OPTIONS[key];
  const others = Object.entries(OPTIONS)
    .filter(([k]) => k !== key)
    .map(([, v]) => `<a href="${v.file}">Option ${v.letter}</a>`)
    .join("");
  const css = [read("src/base.css"), read("src/components.css"), read(`src/${key}.css`)].join("\n");
  return `<!doctype html>
<html lang="en" data-option="${key}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>infra-plane · product · round 1 · option ${o.letter}, ${o.name}</title>
<script>${read("src/head.js")}</script>
<style>
${tokens}

${css}
</style>
</head>
<body>
<div class="round-controls" role="group" aria-label="Mock-up controls (not part of the design)">
<span class="rc-title">Option ${o.letter}: ${o.name}</span>
<span class="rc-note">Controls, not part of the design</span>
${seg("screen", F.SCREENS)}
${seg("theme", [
  ["light", "Light"],
  ["dark", "Dark"],
])}
${seg("width", [
  ["wide", "Wide"],
  ["narrow", "Narrow 390"],
])}
<nav class="rc-links" aria-label="Round 1 pages"><a href="index.html">Overview</a>${others}</nav>
</div>
<div class="stage"><div class="frame" data-slot="mockup">
${o.render()}
</div></div>
<template id="ic-sun">${shellIcons.sun}</template>
<template id="ic-moon">${shellIcons.moon}</template>
<script>
${read("src/app.js")}
</script>
</body>
</html>
`;
}

// ---- Overview ---------------------------------------------------------------------------------------

const i = (n, cls = "") =>
  Array.from({ length: n }, () => `<i${cls ? ` class="${cls}"` : ""}></i>`).join("");
const WIRES = {
  a: `<div class="wire wire-a" aria-hidden="true"><div class="wire-frame"><div class="w-side">${i(1, "on")}<i class="gap"></i>${i(5)}<i class="gap"></i>${i(4)}<i class="gap"></i>${i(5)}<i class="gap"></i>${i(2)}<i class="gap"></i>${i(3)}<i class="gap"></i>${i(4)}</div><div class="w-main">${Array.from({ length: 5 }, () => `<div class="w-panel">${i(1, "on")}${i(3)}</div>`).join("")}</div></div></div>`,
  b: `<div class="wire wire-b" aria-hidden="true"><div class="wire-frame"><div class="w-bar">${i(1, "on")}${i(4)}</div><div class="w-main"><div class="w-list">${Array.from({ length: 7 }, (_, n) => `<span${n === 0 ? ' class="sel"' : ""}>${i(1, "on")}${i(1)}</span>`).join("")}</div><div class="w-detail"><div class="w-panel">${i(4)}</div><div class="w-panel">${i(1, "on")}${i(2)}</div></div></div></div></div>`,
  c: `<div class="wire wire-c" aria-hidden="true"><div class="wire-frame"><div class="w-bar">${i(1)}<i class="field"></i>${i(3)}</div><div class="w-body"><div class="w-side">${i(12)}</div><div class="w-matrix">${Array.from({ length: 7 }, (_, r) => `<i></i>${Array.from({ length: 7 }, (_, c) => `<i class="dot${(r * 3 + c * 5) % 11 === 0 ? " on" : ""}"></i>`).join("")}`).join("")}</div></div></div></div>`,
};

const CARDS = {
  a: {
    thesis: "Everything has an address; the operator always knows where they are.",
    how: "A persistent sidebar of 28 sections in 7 groups. Home is an Overview with one summary panel per domain. Ask is a section like any other.",
    risk: "About twenty-five destinations, and the operator has to go and look. The Overview tends to become a wall of tiles: the nine items that need the operator are spread over four panels.",
    seen: "On a 900 px high screen the sidebar scrolls. Beside the Ask screen's own rail it makes two navigation columns.",
  },
  b: {
    thesis:
      "The product's job is to say what needs you, with the proof; healthy things stay quiet.",
    how: "Home is one ranked inbox of nine items; selecting one opens its evidence in place. Five top-level items. Reports are filtered views of Estate.",
    risk: 'What is fine is invisible, so trust rests on the ranking and on "all clear" being believed. Reports are one step further away than in A.',
    seen: "The image update and the plan that deploys it are two items for one decision. On a narrow screen the quiet summary shrinks to one line.",
  },
  c: {
    thesis: "The realm is the interface; every fact lives on the thing it is about.",
    how: "Home is the coverage matrix: 7 services against 7 kinds of cover. An estate tree stays on the left; every feature is a tab on the entity page; a command bar goes, runs and asks.",
    risk: "Cross-cutting work (every backup, every expiry) is harder; the tree grows long; entity pages accrete tabs.",
    seen: "Certificate expiry has no matrix column, so it shows only as a flag. The backups report is reached through a column heading. Eight tabs scroll sideways at 390 px.",
  },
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
  const photos = F.BACKUPS.find((b) => b.service === "photos");
  const cols = F.COVERAGE_COLS;
  const mini = ["wiki", "photos", "dns"]
    .map(
      (n) =>
        `<tr><th scope="row" class="mono">${n}</th>${F.SERVICES[n].coverage.map((st, k) => `<td>${pill(cols[k].family, st, { compact: true, name: `${n}, ${cols[k].label.toLowerCase()}` })}</td>`).join("")}</tr>`,
    )
    .join("");
  return `<section class="additions" id="additions" aria-labelledby="additions-h">
<h2 id="additions-h">Proposed design-system additions</h2>
<p class="lede">The same on all three pages, so they can be judged apart from the layouts. They are evaluated in the spec, not picked in this round. Every colour is an existing Signal token: no token was added.</p>
<h3 style="margin-top:20px">New state families</h3>
<p class="lede">Icon, hue and rung as the brief lists them, in both themes. Amber does not appear. Red appears on failed, on <code>expired</code> and on <code>down</code>: the last two need the <code>danger</code> allowlist to grow.</p>
<div class="fam"><div class="fam-row head"><div>Family</div><div>Light</div><div>Dark</div></div>${famRows(PROPOSED)}${famRows(EXTRA, "not in the brief: needed by the matrix")}</div>
<h3 style="margin-top:28px">New components</h3>
<p class="lede">Anatomy only. These follow the theme of this page: use the theme control at the top.</p>
<div class="comp-grid">
${comp("Diff view", "Added lines on the ok tint with a + gutter. Removed lines sunken and muted with a − gutter: not red, removal is not failure.", diffView(F.PLAN.diff, "Compose file, deployed against plan"))}
${comp("Blast radius list", "The affected entities, each with its relation.", blastList([...F.PLAN.blast, F.PLAN.untouched]))}
${comp("Sparkline", "One series in the accent, the forecast dashed, a threshold line in neutral, the last value as text.", `<div class="comp-row">${sparkline(photos.spark)}${sparkline({ values: [71, 72, 74, 76, 79, 82, 85, 87], forecast: [87, 91, 95], threshold: 95, last: "87 %" }, "Disk use")}${sparkline(F.BACKUPS[3].spark)}</div>`)}
${comp("Age meter", "A fact's age against its limit, with the Proof age pill.", `<div class="comp-row">${ageMeter({ age: 5, limit: 90, state: "fresh" })}${ageMeter({ age: 82, limit: 90, state: "due" })}</div><div class="comp-row">${ageMeter({ age: 94, limit: 90, state: "overdue" })}${ageMeter({ state: "none" })}</div>`)}
${comp("Coverage cell", "One Signal pill without its label. The label is the accessible name and the tooltip.", `<div class="tbl-wrap"><table class="tbl mini-matrix"><thead><tr><th scope="col">Service</th>${cols.map((c) => `<th scope="col">${c.label}</th>`).join("")}</tr></thead><tbody>${mini}</tbody></table></div>`, "span", true)}
${comp("Entity header", "Kind icon, name, breadcrumb host / VM / stack, the entity's top pills, and its actions.", entityHeader({ kind: "service", kindLabel: "Service", name: "photos", crumbs: [inert(F.NODE.name), inert("vm-example-02"), "stack photos"], pills: [pill("VM", "running"), pill("Backup", "verified"), ...F.SERVICES.photos.flags.map((f) => flag(f))], actions: [`<button type="button" class="btn">Restart</button>`, `<button type="button" class="btn">Deploy</button>`] }), "span")}
${comp("Timeline row and incident group", "Time, actor tag, kind icon, one-line summary, state and link. An incident groups its rows.", timelineList(F.TIMELINE.slice(1, 5), inert("Open the incident")), "span", true)}
${comp("Tool-call row", `Tool name and arguments, duration, result summary, expandable raw result. ${icon("eye")} marks a read-only tool; ${icon("pencil")} a write proposal, which becomes a plan link.`, `<ol class="tools">${[F.RUN.calls[3], F.RUN.calls[6]].map((c, k) => toolRow(c, k === 0 ? 3 : 6, inert("plan-0042", "mono"))).join("")}</ol>`, "span", true)}
</div>
</section>`;
}

function indexPage() {
  const cards = Object.entries(OPTIONS)
    .map(([k, o]) => {
      const c = CARDS[k];
      return `<article class="opt">${WIRES[k]}
<div class="body">
<span class="k">Option ${o.letter}</span>
<h2>${o.name}</h2>
<p class="thesis">${c.thesis}</p>
<p>${c.how}</p>
<p><b>Main risk.</b> ${c.risk}</p>
<p><b>What the mock-up showed.</b> ${c.seen}</p>
<div class="links"><a class="primary" data-href="${o.file}?screen=home">Open option ${o.letter}</a><a data-href="${o.file}?screen=service">Service page</a><a data-href="${o.file}?screen=home&width=narrow">Narrow</a></div>
</div></article>`;
    })
    .join("\n");
  const where = [
    ["Home", "Overview: one panel per domain", "Inbox: nine ranked items", "Coverage matrix"],
    [
      "Service page",
      "Estate, Services, photos",
      "Estate, photos",
      "Tree, photos; sections are tabs",
    ],
    [
      "Backups",
      "Reliability, Backups",
      "Estate with the Backups report",
      "A matrix column, opened",
    ],
    [
      "Approve",
      "Changes, Plans, plan-0041",
      "Inbox item 1, evidence in place",
      "Plans in the top bar",
    ],
    ["Timeline", "Changes, Timeline", "Top-level Timeline", "Timeline in the top bar"],
    ["Agent run", "Agents, Runs, run-0117", "Agents, or inbox item 7", "Agents in the top bar"],
    [
      "Ask",
      "Knowledge, Ask, as built",
      '"Ask about this" with a scope chip',
      "Command bar with the scope chip photos",
    ],
  ]
    .map(
      ([s, a, b, c], n) =>
        `<tr><th scope="row"><code>${F.SCREENS[n][0]}</code> ${s}</th><td>${a}</td><td>${b}</td><td>${c}</td></tr>`,
    )
    .join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>infra-plane · product · round 1 overview</title>
<script>document.documentElement.dataset.theme = new URLSearchParams(location.search).get("theme") === "dark" ? "dark" : "light";</script>
<style>
${tokens}

${read("src/base.css")}
${read("src/components.css")}
${read("src/index.css")}
</style>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<main class="index" id="main" tabindex="-1">
<div class="top"><div>
<h1>Product · design round 1</h1>
<p class="lede">TASK-96. Three options for the spine of the product: where the operator lands, how they find a thing, and how cross-cutting work and per-thing work reach each other. One fixture, the same seven screens, the same Signal tokens and proposed components in each. They differ in structure only. This page does not recommend one: the operator picks, and the pick goes into <code>docs/decisions/task-96-product-ia.md</code>.</p>
</div>
<div class="rc-group"><span class="rc-label" id="th-l">Theme</span><div class="seg" role="group" aria-labelledby="th-l"><button type="button" data-theme-set="light" aria-pressed="true">Light</button><button type="button" data-theme-set="dark" aria-pressed="false">Dark</button></div></div></div>
<section class="opts" aria-label="The three options">
${cards}
</section>
<p class="lede">The drawings above are schematics of each structure, not screenshots.</p>
<h2>The same seven screens, and where each option puts them</h2>
<table class="plain">
<thead><tr><th scope="col">Screen</th><th scope="col">A, Console</th><th scope="col">B, Inbox</th><th scope="col">C, Estate</th></tr></thead>
<tbody>${where}</tbody>
</table>
<h2>Driving the pages</h2>
<p class="lede">Each page has a control strip above the mock-up for screen, theme and width. They can also be set by query, for example <code>option-b.html?screen=approve&amp;theme=dark&amp;width=narrow</code>. Links inside a mock-up move between the seven screens where the option's structure implies a link.</p>
<ul class="plain-list">
<li>B: select any of the nine inbox items to see its evidence. <code>item</code> in the query selects one, for example <code>?screen=home&amp;item=drift</code>.</li>
<li>C: the command bar opens with Ctrl or Cmd+K and from the field in the header. Type to filter; Enter on a question shows the answer. The tabs on the photos page and the tree's toggles work.</li>
<li>Citation chips open their card on hover, click or Enter.</li>
<li>The fixture is placeholders only (<code>example.internal</code>, <code>vm-example-01</code>, <code>demo-operator</code>). Nothing here is site data. Buttons that would open a plan do nothing.</li>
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

for (const key of Object.keys(OPTIONS))
  writeFileSync(join(here, OPTIONS[key].file), optionPage(key));
writeFileSync(join(here, "index.html"), indexPage());
console.log("wrote option-a.html, option-b.html, option-c.html, index.html");
