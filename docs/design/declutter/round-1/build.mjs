// Emits option-a.html, option-b.html, option-c.html and index.html from src/. No dependencies.
// Run: node docs/design/declutter/round-1/build.mjs
// Declutter, design round 1 (TASK-158): the plan page and the runbook page. The frame is the
// confirmed product mock-up's, reached through the context-engines round's frame and kit, so the
// shell here is the confirmed shell. The one frame change is the operator's: Agents is Automation.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { app } from "../../context-engines/round-1/src/frame.mjs";
import { shellIcons } from "../../product/confirmed/src/shell.mjs";
import { optionA, optionB, optionC, SCREENS } from "./src/options.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, p), "utf8");
const confirmed = (p) => readFileSync(join(here, "../../product/confirmed/src", p), "utf8");
const engines = (p) => readFileSync(join(here, "../../context-engines/round-1/src", p), "utf8");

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

const frameCss = ["base.css", "components.css", "b.css", "c.css", "hybrid.css"]
  .map(confirmed)
  .join("\n");

const seg = (name, label, items) =>
  `<div class="rc-group"><span class="rc-label" id="rc-${name}">${label}</span><div class="seg" role="group" aria-labelledby="rc-${name}">${items.map(([v, l]) => `<button type="button" data-set="${name}:${v}" aria-pressed="false">${l}</button>`).join("")}</div></div>`;

const OPTIONS = [optionA(), optionB(), optionC()];
const file = (o) => `option-${o.key}.html`;

function viewMap(o) {
  const map = {};
  for (const v of o.views)
    map[v.id] = { view: v.id, tree: v.tree, here: v.here, nav: v.nav, title: v.title, tk: v.id };
  return map;
}

/** The frame, with the top bar pointed at this round's screens and Agents renamed Automation. */
function shell(o) {
  return app({ home: o.home, views: o.views, treeHtml: "", profiles: o.profiles })
    .replaceAll('href="#plan" data-navkey="plans"', 'href="#review" data-navkey="plans"')
    .replaceAll('href="#" data-inert data-navkey="agents"', 'href="#runbook" data-navkey="agents"')
    .replaceAll("Agents", "Automation");
}

function optionPage(o) {
  const map = viewMap(o);
  const heres = [...new Set(o.views.map((v) => v.here))];
  const showCss = [
    o.views.map((v) => `html[data-view="${v.id}"] .view[data-view="${v.id}"]`).join(",\n") +
      " {\n  display: block;\n}",
    ".panel [data-here] {\n  display: none;\n}",
    heres.map((h) => `html[data-here="${h}"] .panel .here-set[data-here="${h}"]`).join(",\n") +
      " {\n  display: block;\n}",
    heres.map((h) => `html[data-here="${h}"] .panel .ctxb-row[data-here="${h}"]`).join(",\n") +
      " {\n  display: contents;\n}",
  ].join("\n");
  const others = OPTIONS.filter((x) => x !== o)
    .map((x) => `<a href="${file(x)}">Option ${x.key.toUpperCase()}</a>`)
    .join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>infra-plane · declutter · option ${o.key.toUpperCase()}</title>
<meta name="description" content="Design round 1 for decluttering the plan page and the runbook page of a homelab control plane. ${o.title}. Interactive mock-up in light and dark with placeholder data only.">
<script>window.__VIEWS__=${JSON.stringify(map)};window.__HOME__=${JSON.stringify(o.home)};</script>
<script>${engines("head.js")}</script>
<style>
${tokens}

${frameCss}

${engines("engines.css")}
${read("src/declutter.css")}
${showCss}
</style>
</head>
<body data-title="Declutter · option ${o.key.toUpperCase()}">
<div class="round-controls" role="group" aria-label="Mock-up controls (not part of the design)">
<span class="rc-title">${o.title}</span>
<span class="rc-note">Controls, not part of the design</span>
<div class="rc-group"><label class="rc-label" for="rc-screen-sel">Screen</label><select id="rc-screen-sel">${o.views.map((v) => `<option value="${v.id}">${v.title}</option>`).join("")}</select></div>
${seg("theme", "Theme", [
  ["light", "Light"],
  ["dark", "Dark"],
])}
${seg("width", "Width", [
  ["wide", "1440"],
  ["narrow", "390"],
])}
${seg("panel", "Assistant", [
  ["closed", "Closed"],
  ["open", "Open"],
])}
<nav class="rc-links" aria-label="Pages of this round"><a href="index.html">Comparison</a>${others}</nav>
</div>
<div class="stage"><div class="frame" data-slot="mockup">
${shell(o)}
</div></div>
<template id="ic-sun">${shellIcons.sun}</template>
<template id="ic-moon">${shellIcons.moon}</template>
<script>
${engines("app.js")}
${read("src/tabs.js")}
</script>
</body>
</html>
`;
}

// ---- Comparison page ---------------------------------------------------------------------------------
const SUB = {
  a: "Everything is on the page in reading order, closed. Nothing moves; a thing opens where it is. The same brief fits the chat plan block and a runbook step without change.",
  b: "The page asks one question at a time and changes shape as the plan moves on. The least on screen of the three. Detail is two clicks away instead of one.",
  c: "Nothing is folded away; it is sorted. The decision and the buttons never scroll off, which suits long plans and long runbooks on a wide screen. The busiest of the three.",
};
const CMP = [
  [
    "On screen before any click (plan)",
    "Title, one sentence, five facts, buttons, five closed drawers.",
    "Stage strip, one card: question, sentence, five facts, buttons. One closed control.",
    "Rail: sentence, five facts, buttons. Pane: the five steps as one line each, four more tabs.",
  ],
  [
    "Clicks to the raw change",
    "One: open the drawer.",
    "Two: Show the full plan, then the drawer.",
    "One: the tab.",
  ],
  [
    "While it runs",
    "Progress line, and the running step open with its live output.",
    "Only the running step: progress, a dot for each step, live output.",
    "Progress in the rail; the steps tab shows the running step open.",
  ],
  [
    "Runbook: where the approval is",
    "In the step's row, which opens when the run stops there.",
    "The centre card. Earlier steps are one-line receipts above it.",
    "The pane, for the step chosen in the rail's list.",
  ],
  [
    "Runbook: seeing earlier output",
    "Open the step's row.",
    "The receipt's own output link.",
    "Press the step in the rail.",
  ],
  [
    "On a phone",
    "The same page, narrower.",
    "The same page, narrower. Stage names shorten to numbers.",
    "The rail stacks above the pane, so it becomes close to A with tabs.",
  ],
  [
    "Cost to build",
    "Lowest. The plan card gains a brief and folds its sections.",
    "Middle. A state-led page and a guided run view are new.",
    "Highest. Two new two-pane layouts, each with a narrow fallback.",
  ],
];
const PROPOSALS = [
  [
    "P1",
    "A plan brief",
    "A plain-words title, one sentence and three to six key facts, declared by each kind of action. A drill says which backup, which temporary VM, what it touches, how long, what it leaves.",
  ],
  [
    "P2",
    "Named the way you'd say it",
    "A backup is its time and size. The file name is one click away, beside it.",
  ],
  [
    "P3",
    "Steps are one line each",
    "In words, with state and time. Parameters, raw JSON and output open on click.",
  ],
  [
    "P4",
    "Real progress",
    "“Step 3 of 5”, plus what the step itself reports. No bar without a number behind it.",
  ],
  ["P5", "Output lives with its step", "On the plan page and the runbook page alike."],
  [
    "P6",
    "“Approved, not run yet” is loud",
    "Its own band and one button. For a plan that is not destructive the main button is “Approve and run”.",
  ],
  [
    "P7",
    "One main button on a run",
    "Steps that only read run on their own up to the next command. An open run says it is waiting for you.",
  ],
  [
    "P8",
    "The plan is in the step",
    "A runbook command shows its exact text, where it runs, Approve and its output in place. No second page.",
  ],
];
const QUESTIONS = [
  [
    "Q1",
    "Fold the raw change by default when a plan is not destructive?",
    "Yes. It stays one click away on every approval, and opens by itself on a destructive plan. This changes one line of the product spec, which says “always in view”.",
  ],
  [
    "Q2",
    "Build the summary from the plan's own data, or have AI write it?",
    "From the data. Then the summary can never disagree with what runs. The assistant can still explain a plan when asked, marked as its own words.",
  ],
  [
    "Q3",
    "One “Approve and run” button for plans that are not destructive?",
    "Yes. Both audit entries are still written. “Approve only” stays for approving now and running later. Destructive plans keep two steps.",
  ],
  [
    "Q4",
    "May a run ask for one approval covering all its commands, shown in full up front?",
    "Offer it as a choice when the run starts (it is drawn on the “before a run” screen). Commands only, never a destructive step, and a failed command stops the run. It needs an ADR, because it changes what one approval covers.",
  ],
  [
    "Q5",
    "Which option for the plan page, and which for the runbook page?",
    "A for both. It is the least to build, the same brief works in chat and inside a runbook step, and it holds up on a phone. C's runbook is worth a look if your runbooks get long.",
  ],
];

function indexPage() {
  const cards = OPTIONS.map((o) => {
    const group = (label, from, to_) =>
      `<li class="grp">${label}</li>${SCREENS.slice(from, to_)
        .map(
          ([id, l]) =>
            `<li><a href="${file(o)}#${id}"><span>${l.replace(/^(Plan|Runbook): /, "")}</span><span>#${id}</span></a></li>`,
        )
        .join("")}`;
    return `<section class="opt" aria-labelledby="opt-${o.key}"><div class="opt-head"><span class="opt-letter" aria-hidden="true">${o.key.toUpperCase()}</span><h3 id="opt-${o.key}">${o.title.slice(3)}</h3><p>${o.lead} ${SUB[o.key]}</p></div><ul>${group("The plan page", 0, 4)}${group("The runbook page", 4, 8)}</ul><div class="opt-foot"><a class="open" href="${file(o)}">Open option ${o.key.toUpperCase()}</a></div></section>`;
  }).join("\n");
  const rows = CMP.map(
    ([k, ...v]) => `<tr><th scope="row">${k}</th>${v.map((c) => `<td>${c}</td>`).join("")}</tr>`,
  ).join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>infra-plane · declutter · design round 1</title>
<meta name="claude:search" content="Comparison page for three mock-up options of a quieter plan page and runbook page in a homelab control plane app. It links to every screen of each interactive mock-up and lists shared proposals and open questions. Design review, light and dark themes, placeholder data.">
<meta name="description" content="Comparison of three options for a quieter plan page and runbook page in a homelab control plane, with links to every screen of each mock-up. Placeholder data only.">
<script>document.documentElement.dataset.theme = "light";</script>
<style>
${tokens}

${engines("index.css")}
${read("src/index-extra.css")}
</style>
</head>
<body>
<div class="wrap">
<header class="top"><div><p class="eyebrow">TASK-158 · declutter · design round 1</p><h1>A quieter plan page and runbook page</h1><p class="lede">The rule for this pass: show only what you must see to decide or to know what happened, and keep everything else one click away. This round applies it to the two pages that slowed the live test most. Each option draws the same restore drill and the same runbook, in four states each, and the buttons inside the mock-ups walk you through the flow. Placeholder data only.</p></div><button type="button" class="theme-btn" id="theme">Dark</button></header>
<div class="options">
${cards}
</div>
<h2>Side by side</h2>
<div class="cmp-wrap"><table class="cmp"><thead><tr><th scope="col">Question</th><th scope="col">A. Drawers</th><th scope="col">B. Focus</th><th scope="col">C. Rail</th></tr></thead><tbody>${rows}</tbody></table></div>
<h2>The same in all three</h2>
<p class="muted">These eight changes are drawn the same way in every option. Each fixes something from the live test, and each can be accepted or refused on its own.</p>
<ol class="props">${PROPOSALS.map(([n, t, d]) => `<li><span class="prop-n mono">${n}</span><span><b>${t}.</b> ${d}</span></li>`).join("")}</ol>
<h2>Five questions</h2>
<ol class="qs">${QUESTIONS.map(([n, q, r]) => `<li><p class="q"><span class="prop-n mono">${n}</span><b>${q}</b></p><p class="rec"><span class="rec-l">Recommended</span> ${r}</p></li>`).join("")}</ol>
<h2>Not in this round</h2>
<ul class="notes">
<li>A destructive plan keeps its amber band, its loss list and its two-step guard, open, as built. Only what is safe to fold is folded.</li>
<li>The other live-test findings (the Test connection result, pools on the Estate, the search snippet column, the approved plan block in chat) belong to the later phases of the run-through.</li>
<li>In each mock-up, the controls above the frame switch screen, theme and width and open the assistant panel.</li>
</ul>
</div>
<script>
(() => {
  const b = document.getElementById("theme");
  b.addEventListener("click", () => {
    const r = document.documentElement;
    r.dataset.theme = r.dataset.theme === "dark" ? "light" : "dark";
    b.textContent = r.dataset.theme === "dark" ? "Light" : "Dark";
  });
})();
</script>
</body>
</html>
`;
}

for (const o of OPTIONS) {
  writeFileSync(join(here, file(o)), optionPage(o));
  console.log(`${file(o)}: ${o.views.length} screens`);
}
writeFileSync(join(here, "index.html"), indexPage());
console.log("index.html");
