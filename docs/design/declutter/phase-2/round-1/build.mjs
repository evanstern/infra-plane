// Emits index.html: the plan block in chat, the Inbox, the plans list and the Timeline.
// Run: node docs/design/declutter/phase-2/round-1/build.mjs
// Declutter, phase 2, design round 1 (TASK-158). Content, styles and behaviour come from round 1; this
// round adds only the tabbed layout (src/option.mjs, src/phase-2.css).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { app } from "../../../context-engines/round-1/src/frame.mjs";
import { shellIcons } from "../../../product/confirmed/src/shell.mjs";
import { option } from "./src/option.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, p), "utf8");
const confirmed = (p) => read(join("../../../product/confirmed/src", p));
const engines = (p) => read(join("../../../context-engines/round-1/src", p));
const round1 = (p) => read(join("../../round-1/src", p));

// The real Signal tokens, copied verbatim from the UI package: space tokens, light and dark blocks.
const tokensSrc = read("../../../../../packages/ui/src/styles/tokens.css");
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

const o = option();
const map = Object.fromEntries(
  o.views.map((v) => [
    v.id,
    { view: v.id, tree: v.tree, here: v.here, nav: v.nav, title: v.title, tk: v.id },
  ]),
);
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
// The frame, with the top bar pointed at this round's screens and Agents renamed Automation.
const shell = app({ home: o.home, views: o.views, treeHtml: "", profiles: o.profiles })
  .replaceAll('href="#plan" data-navkey="plans"', 'href="#review" data-navkey="plans"')
  .replaceAll('href="#" data-inert data-navkey="agents"', 'href="#runbook" data-navkey="agents"')
  .replaceAll('href="#" data-inert data-navkey="inbox"', 'href="#inbox" data-navkey="inbox"')
  .replaceAll(
    'href="#" data-inert data-navkey="timeline"',
    'href="#timeline" data-navkey="timeline"',
  )
  .replaceAll('href="#review" data-navkey="plans"', 'href="#plans" data-navkey="plans"')
  .replaceAll("Agents", "Automation");

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>infra-plane · declutter · phase 2 · design round 1</title>
<meta name="claude:search" content="Interactive mock-up of how a plan is shown outside its own page in a homelab control plane app: as a block in a conversation, an Inbox item, a row in the plans list and a row on the Timeline. A Screen menu switches between five screens. Design review, light and dark themes, placeholder data.">
<script>window.__VIEWS__=${JSON.stringify(map)};window.__HOME__=${JSON.stringify(o.home)};</script>
<script>${engines("head.js")}</script>
<style>
${tokens}

${frameCss}

${engines("engines.css")}
${round1("declutter.css")}
${read("../../round-2/src/round-2.css")}
${read("src/phase-2.css")}
${showCss}
</style>
</head>
<body data-title="Declutter · phase 2">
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
</div>
<div class="stage"><div class="frame" data-slot="mockup">
${shell}
</div></div>
<template id="ic-sun">${shellIcons.sun}</template>
<template id="ic-moon">${shellIcons.moon}</template>
<script>
${engines("app.js")}
${round1("tabs.js")}
</script>
</body>
</html>
`;
writeFileSync(join(here, "index.html"), html);
console.log(`index.html: ${o.views.length} screens`);
