// Emits option-a.html, option-b.html, option-c.html and index.html from src/.
// No dependencies. Run: node docs/design/chat/round-1/build.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderPanels, renderStateButtons, shellIcons } from "./src/render.mjs";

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
  a: { file: "option-a.html", name: "Column", letter: "A" },
  b: { file: "option-b.html", name: "Evidence pane", letter: "B" },
  c: { file: "option-c.html", name: "History rail", letter: "C" },
};

const mark = `<svg viewBox="0 0 28 24" aria-hidden="true"><path d="M7 3 H25 L19 11 H1 Z" style="fill: var(--brand-1)"/><path d="M10 13 H27 L21 21 H4 Z" style="fill: var(--brand-2)"/></svg>`;

const NAV = ["Inventory", "Ask", "Conversations", "Plans", "Audit", "Agent keys"];

function shell(panels) {
  const links = NAV.map(
    (n) => `<a href="#"${n === "Ask" ? ' aria-current="page"' : ""}>${n}</a>`,
  ).join("");
  return `<div class="app">
<header class="app-header">
<span class="wordmark" role="img" aria-label="infra-plane">${mark}<span aria-hidden="true">infra-plane</span></span>
<nav class="app-nav" id="app-nav" aria-label="Main">${links}</nav>
<button type="button" class="btn icon ghost nav-toggle" data-action="toggle-nav" aria-expanded="false" aria-controls="app-nav" aria-label="Main menu">${shellIcons.menu}</button>
<button type="button" class="btn icon ghost" data-action="toggle-theme"></button>
<span class="app-user">Operator</span>
<button type="button" class="btn signout">Sign out</button>
</header>
<main class="app-main" aria-label="Ask">
${panels}
</main>
</div>`;
}

function optionPage(key) {
  const o = OPTIONS[key];
  const others = Object.entries(OPTIONS)
    .filter(([k]) => k !== key)
    .map(([, v]) => `<a href="${v.file}" data-keep>Option ${v.letter}</a>`)
    .join("");
  const css = [read("src/base.css"), read(`src/${key}.css`)].join("\n");
  return `<!doctype html>
<html lang="en" data-option="${key}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>infra-plane · chat layout · round 1 · option ${o.letter}, ${o.name}</title>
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
<div class="rc-group"><span class="rc-label" id="rc-state">State</span><div class="seg" role="group" aria-labelledby="rc-state">${renderStateButtons()}</div></div>
<div class="rc-group"><span class="rc-label" id="rc-theme">Theme</span><div class="seg" role="group" aria-labelledby="rc-theme"><button type="button" data-set="theme:light" aria-pressed="false">Light</button><button type="button" data-set="theme:dark" aria-pressed="false">Dark</button></div></div>
<div class="rc-group"><span class="rc-label" id="rc-width">Width</span><div class="seg" role="group" aria-labelledby="rc-width"><button type="button" data-set="width:wide" aria-pressed="false">Wide</button><button type="button" data-set="width:narrow" aria-pressed="false">Narrow 390</button></div></div>
<nav class="rc-links" aria-label="Round 1 pages"><a href="index.html">Overview</a>${others}</nav>
</div>
<div class="stage"><div class="frame" data-slot="mockup">
${shell(renderPanels(key))}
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

const CARDS = {
  a: {
    thesis:
      "One centred reading column: citations are chips at the end of each sentence, and every answer carries its own collapsible Sources list.",
    best: "Reading the answer and working on a narrow screen. Nothing competes with the text, the layout is the same at every width, and it is the closest to the current screen and to the AI Elements defaults.",
    risk: "Verdict and freshness sit behind a toggle, one step from the claim. Comparing sources across answers means opening several lists, and history stays a separate page.",
  },
  b: {
    thesis:
      "The evidence is always on screen: a pane beside the conversation lists the selected answer's sources with verdict and freshness, linked to the chips in both directions.",
    best: "Checking an answer. Which citations hold up, which went stale and what each source said is visible without opening anything, and the selection links chip and source both ways.",
    risk: "It costs about a third of the width, and below a medium width it becomes a drawer, so the narrow experience is option A plus a button. Two scroll areas and a selection state to build and test.",
  },
  c: {
    thesis:
      "History is one click away: a rail of past conversations on the left, the conversation in the middle, and each citation opens a hover card with excerpt, verdict and freshness.",
    best: "Moving between conversations and returning to an earlier question. The answer text stays clean, with a one-line sources summary, and the detail is there when a chip is hovered or focused.",
    risk: "Evidence detail depends on hover and focus cards: it is hidden until asked for, awkward on touch, and a card can cover the sentence being checked. The rail spends width on something not needed mid-question and overlaps the Conversations page.",
  },
};

function indexPage() {
  const cards = Object.entries(OPTIONS)
    .map(([k, o]) => {
      const c = CARDS[k];
      const base = `${o.file}?state=answered&width=wide&embed=1`;
      return `<article class="card">
<div class="thumb" aria-hidden="true"><iframe title="Preview of option ${o.letter}" src="${base}" data-base="${base}" tabindex="-1" loading="lazy"></iframe></div>
<div class="body">
<span class="k">Option ${o.letter}</span>
<h2 class="name" style="margin:0">${o.name}</h2>
<p class="thesis">${c.thesis}</p>
<p><b>Best at.</b> ${c.best}</p>
<p class="risk"><b>Main risk.</b> ${c.risk}</p>
<div class="links"><a class="primary" data-href="${o.file}?state=answered">Open option ${o.letter}</a><a data-href="${o.file}?state=streaming">Streaming</a><a data-href="${o.file}?state=answered&width=narrow">Narrow</a><a data-href="${o.file}?state=second-turn">Second turn</a></div>
</div></article>`;
    })
    .join("\n");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>infra-plane · chat layout · round 1 overview</title>
<style>
${tokens}

${read("src/base.css")}
${read("src/index.css")}
</style>
</head>
<body>
<main>
<div class="top"><div>
<h1>Chat screen · design round 1</h1>
<p class="lede">TASK-36. Three layouts for the question-and-answer screen, one fixture conversation, the same Signal tokens, chip, wording and states in each. They differ in layout only. This page does not recommend one: the operator picks, and the pick goes into <code>docs/decisions/task-36-chat-layout.md</code>.</p>
</div>
<div class="rc-group"><span class="rc-label">Theme</span><div class="seg" role="group" aria-label="Theme"><button type="button" data-theme-set="light" aria-pressed="true">Light</button><button type="button" data-theme-set="dark" aria-pressed="false">Dark</button></div></div></div>
<section class="cards" aria-label="The three options">
${cards}
</section>
<h2>Every page shows the same seven states</h2>
<ul class="plain">
<li>Empty conversation with the prompt.</li>
<li>Streaming: question sent, sources found, first sentences in, verdicts still checking.</li>
<li>Answered, with all four citation states: supported, unsupported, checking, stale.</li>
<li>Abstained: "No answer", the reason and what was searched.</li>
<li>Retracted answer, and a cut-off answer.</li>
<li>Error (model unavailable) and an interrupted stream.</li>
<li>A second turn in the same conversation, for rhythm and scroll.</li>
</ul>
<h2>Driving the pages</h2>
<p class="lede">Each page has a control strip above the mock-up for state, theme and width. They can also be set by query, for example <code>option-b.html?state=answered&amp;theme=dark&amp;width=narrow</code>.</p>
<table>
<thead><tr><th>Parameter</th><th>Values</th></tr></thead>
<tbody>
<tr><td><code>state</code></td><td><code>empty</code>, <code>streaming</code>, <code>answered</code>, <code>abstained</code>, <code>retracted</code>, <code>error</code>, <code>second-turn</code></td></tr>
<tr><td><code>theme</code></td><td><code>light</code>, <code>dark</code></td></tr>
<tr><td><code>width</code></td><td><code>wide</code> (up to 1440 px), <code>narrow</code> (390 px)</td></tr>
</tbody>
</table>
<h2>Notes for the comparison</h2>
<ul class="plain">
<li>The fixture is placeholders only (<code>example.internal</code>, <code>vm-example-01</code>). Nothing here is site data.</li>
<li>The prompt input is inert apart from focus. There is no stream and no server: the layout is the question.</li>
<li>Option C opens the citation card on hover and on keyboard focus, as this round's brief asks. The current chip component opens it on hover and on Enter or Space only; a pick of C would settle which.</li>
</ul>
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
