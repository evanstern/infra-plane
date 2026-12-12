// Emits option-a.html, option-b.html, option-c.html and index.html from src/. No dependencies.
// Run: node docs/design/context-engines/round-1/build.mjs
// Context engines, design round 1 (TASK-135). The frame is the confirmed product mock-up's: its
// shell pieces, icons, state table and styles are read from docs/design/product/confirmed/src.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { shellIcons } from "../../product/confirmed/src/shell.mjs";
import { optionA, optionB, optionC } from "./src/options.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, p), "utf8");
const confirmed = (p) => readFileSync(join(here, "../../product/confirmed/src", p), "utf8");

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

/** Every id a fragment may name: a screen, or a section inside one. */
function viewMap(o) {
  const map = {};
  const engines = ["akashic", "open-brain", "team-wiki"];
  for (const v of o.views) {
    const entry = {
      view: v.id,
      tree: v.tree,
      here: v.here,
      nav: v.nav,
      title: v.title,
      tk: engines.includes(v.here) ? v.here : v.id,
    };
    map[v.id] = entry;
    for (const a of v.anchors) map[a] = entry;
  }
  return map;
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
<title>infra-plane · context engines · option ${o.key.toUpperCase()}</title>
<meta name="description" content="Design round 1 for context engines in a homelab control plane. ${o.title}. Interactive mock-up in light and dark with placeholder data only.">
<script>window.__VIEWS__=${JSON.stringify(map)};window.__HOME__=${JSON.stringify(o.home)};</script>
<script>${read("src/head.js")}</script>
<style>
${tokens}

${frameCss}

${read("src/engines.css")}
${showCss}
</style>
</head>
<body data-title="Context engines · option ${o.key.toUpperCase()}">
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
${o.html}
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

// ---- Comparison page ---------------------------------------------------------------------------------
const INDEX = {
  a: {
    sub: "A tree group under the realm, a list at /estate/engines, and an entity page with six tabs for every engine.",
    groups: [
      [
        "Where engines appear",
        [
          ["engines", "The list and the tree group"],
          ["coverage", "Coverage: the Documented card"],
          ["service-akashic", "The stack that runs Akashic"],
        ],
      ],
      [
        "Akashic, the rich page",
        [
          ["akashic", "Overview"],
          ["akashic-corpus", "Corpus"],
          ["akashic-retrieval", "Retrieval"],
          ["akashic-health", "Health"],
          ["akashic-changes", "Changes and capture"],
          ["akashic-settings", "Settings"],
        ],
      ],
      [
        "Open Brain, the thin page",
        [
          ["open-brain", "Overview"],
          ["open-brain-corpus", "Corpus: not reported"],
          ["open-brain-settings", "Settings"],
        ],
      ],
      [
        "Unreachable",
        [
          ["team-wiki", "Overview"],
          ["team-wiki-health", "Health"],
        ],
      ],
      [
        "Writes and answers",
        [
          ["add", "Add engine, in full"],
          ["plan", "The plan a write opens"],
          ["ask", "An answer's Sources line"],
        ],
      ],
    ],
  },
  b: {
    sub: "No tree entry. A Knowledge view beside Coverage, and one full-width report page per engine with Try a search at the top.",
    groups: [
      [
        "Where engines appear",
        [
          ["knowledge", "Knowledge: the lens"],
          ["documented-by", "Documented by, per engine"],
          ["coverage", "Coverage, with the view switch"],
        ],
      ],
      [
        "Akashic, the rich page",
        [
          ["akashic", "Report page, from the top"],
          ["akashic-corpus", "Corpus"],
          ["akashic-retrieval", "Retrieval"],
          ["akashic-capture", "Captured"],
          ["akashic-settings", "Settings"],
        ],
      ],
      [
        "Open Brain, the thin page",
        [
          ["open-brain", "Report page, from the top"],
          ["open-brain-corpus", "Corpus: not reported"],
          ["open-brain-settings", "Settings"],
        ],
      ],
      ["Unreachable", [["team-wiki", "Report page"]]],
      [
        "Writes and answers",
        [
          ["add", "Add engine (as A)"],
          ["plan", "The plan a write opens"],
          ["ask", "An answer's Sources line"],
        ],
      ],
    ],
  },
  c: {
    sub: "The engine is a tab of the service that runs it. Engines with no workload here sit in an External engines group.",
    groups: [
      [
        "Where engines appear",
        [
          ["coverage", "Coverage, tree mark, Documented card"],
          ["external", "External engines"],
        ],
      ],
      [
        "Akashic, on its service",
        [
          ["akashic", "Service overview"],
          ["akashic-engine", "Engine tab: corpus"],
          ["akashic-engine-retrieval", "Engine tab: retrieval"],
          ["akashic-engine-settings", "Engine tab: settings"],
          ["akashic-health", "Health: workload and engine"],
        ],
      ],
      [
        "Open Brain, the thin page",
        [
          ["open-brain", "Overview"],
          ["open-brain-corpus", "Corpus: not reported"],
          ["open-brain-settings", "Settings"],
        ],
      ],
      [
        "Unreachable",
        [
          ["team-wiki", "Overview"],
          ["team-wiki-health", "Health"],
        ],
      ],
      [
        "Writes and answers",
        [
          ["add", "Add engine (as A)"],
          ["plan", "The plan a write opens"],
          ["ask", "An answer's Sources line"],
        ],
      ],
    ],
  },
};
const CMP = [
  [
    "Where engines live",
    "A <b>Context engines</b> group in the tree, under the realm beside the shares. One row per engine with its top flag.",
    "Nowhere in the tree. A <b>Knowledge</b> view of the Estate page, beside Coverage.",
    "On the service that runs it, with an engine mark in the tree. The rest in an <b>External engines</b> group.",
  ],
  [
    "The list of all engines",
    "One table at /estate/engines.",
    "The lens: engines against seven things they can report.",
    "None. External engines have a list; the estate's are found by their mark.",
  ],
  [
    "The management page",
    "Entity page, six tabs: Overview, Corpus, Retrieval, Health, Changes, Settings.",
    "One full-width report page with sections and a sticky section bar. Try a search first.",
    "Two shapes: an Engine tab on a service (Corpus, Retrieval, Settings), and an entity page for an external engine.",
  ],
  [
    "A thin engine",
    "Same tabs; Corpus says it is not reported and offers a sample search.",
    "Same sections; the lens shows the gaps as cells before the page is opened.",
    "Always an external engine page, five tabs.",
  ],
  [
    "1. Matrix: Documented",
    "The cell stays one pill. Hover or focus opens a card naming each engine with its count.",
    "The column heading and its cells open <b>Documented by</b>: services against engines.",
    "The same card as A; engine names open an Engine tab or an external page. Full list on the service's Docs tab.",
  ],
  [
    "2. Assistant: Here I can",
    "Profile <code>estate.engine</code> on every engine tab.",
    "Same profile on the report page; Try a search is on the page, so the search chip matters less.",
    "The service's profile gains the engine chips; an external engine has <code>estate.engine</code>.",
  ],
  [
    "3. Sources line",
    "Engine name links to /estate/engines/&lt;name&gt;.",
    "Links to the report page.",
    "Links to the Engine tab or the external page, by where it runs.",
  ],
  [
    "4. Add engine",
    "Button on the list. Drawn in full: adapter, form, test search, plan.",
    "Button on the lens. Same flow.",
    "Button on External engines. Same flow; where the new engine lands depends on linking it to a workload.",
  ],
  [
    "5. Capture (TASK-53)",
    "Approval in the Inbox. A count on Overview, the queue on Changes.",
    "Approval in the Inbox. A Captured section on the report page.",
    "Approval in the Inbox. A line on the service Overview, the queue on the Engine tab.",
  ],
];

function indexPage() {
  const cards = OPTIONS.map((o) => {
    const ix = INDEX[o.key];
    const ids = new Set(Object.keys(viewMap(o)));
    const lis = ix.groups
      .map(([g, links]) => {
        for (const [id] of links)
          if (!ids.has(id)) throw new Error(`index links to a missing screen: ${o.key}#${id}`);
        return `<li class="grp">${g}</li>${links.map(([id, l]) => `<li><a href="${file(o)}#${id}"><span>${l}</span><span>#${id}</span></a></li>`).join("")}`;
      })
      .join("");
    return `<section class="opt" aria-labelledby="opt-${o.key}"><div class="opt-head"><span class="opt-letter" aria-hidden="true">${o.key.toUpperCase()}</span><h3 id="opt-${o.key}">${o.title.slice(3)}</h3><p>${ix.sub}</p></div><ul>${lis}</ul><div class="opt-foot"><a class="open" href="${file(o)}">Open option ${o.key.toUpperCase()}</a></div></section>`;
  }).join("\n");
  const rows = CMP.map(
    ([k, ...v]) => `<tr><th scope="row">${k}</th>${v.map((c) => `<td>${c}</td>`).join("")}</tr>`,
  ).join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>infra-plane · context engines · design round 1</title>
<meta name="description" content="Comparison of three options for showing context engines in the Estate of a homelab control plane, with links to every screen of each mock-up. Placeholder data only.">
<script>document.documentElement.dataset.theme = "light";</script>
<style>
${tokens}

${read("src/index.css")}
</style>
</head>
<body>
<div class="wrap">
<header class="top"><div><p class="eyebrow">TASK-135 · design round 1</p><h1>Context engines in the Estate</h1><p class="lede">Where engines such as Akashic and Open Brain live in the Estate, and what an engine's management page holds. Three options on the confirmed frame. Each draws four engines: a rich one (<span class="mono">akashic</span>), a second instance (<span class="mono">akashic-lab</span>), a thin one (<span class="mono">open-brain</span> over <span class="mono">source-mcp</span>) and one that is unreachable (<span class="mono">team-wiki</span>). Placeholder data only.</p></div><button type="button" class="theme-btn" id="theme">Dark</button></header>
<div class="options">
${cards}
</div>
<h2>Side by side</h2>
<div class="cmp-wrap"><table class="cmp"><thead><tr><th scope="col">Question</th><th scope="col">A. Estate group</th><th scope="col">B. Knowledge lens</th><th scope="col">C. On the workload</th></tr></thead><tbody>${rows}</tbody></table></div>
<h2>The same in all three</h2>
<ul class="notes">
<li><b>Capabilities drive the page.</b> A section is drawn only when the adapter reports it. The Overview lists what each engine reports and marks which capabilities are proposed by this round.</li>
<li><b>Retrieval comes from infra-plane's own records</b> of the answers it gave, so it is the same for a rich engine, a thin one and one that is unreachable.</li>
<li><b>Every write is a plan.</b> Reload, resync, a setting, a secret reference, add, remove and a captured item each carry the "makes a plan" mark and open the plan page.</li>
<li><b>Settings show where each value comes from</b> (file, environment, in app, default). A token is only ever a secret reference name.</li>
<li>In each mock-up, the controls above the frame switch theme and width and open the assistant panel, whose "Here I can" set follows the screen.</li>
</ul>
<p class="muted">The report with strengths, risks, port capabilities and cards is <span class="mono">REPORT.md</span> beside this page.</p>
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
