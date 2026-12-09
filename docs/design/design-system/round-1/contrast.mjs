#!/usr/bin/env node
// TASK-9 round 1 — contrast gate for the design-direction mocks.
//
// For each page it:
//   1. parses the two hex token blocks, [data-theme="light"]{...} and [data-theme="dark"]{...};
//   2. reads the declared pairs from <script type="application/json" id="contrast-pairs">;
//   3. checks every text pair >= 4.5:1 and every graphic pair >= 3:1, in both themes;
//   4. reports the relative-luminance spread among the declared status-fill tokens;
//   5. lints: colour literals, rgba/hsl, opacity or color-mix outside the token blocks,
//      undefined tokens, text tokens that appear in no pair, var() references to nothing.
// Writes contrast-report.md beside itself. Exits 1 on any failure.
//
// Usage: node contrast.mjs            (all pages)
//        node contrast.mjs page.html  (one page, for iteration)

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ALL_PAGES = ["option-a.html", "option-b.html", "option-c.html", "index.html"];
const PAGES = process.argv.length > 2 ? process.argv.slice(2) : ALL_PAGES;
const TEXT_MIN = 4.5;
const GRAPHIC_MIN = 3.0;

function hexToRgb(hex) {
  let h = hex.replace("#", "").toLowerCase();
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  if (!/^[0-9a-f]{6}$/.test(h)) return null;
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}
function luminance(hex) {
  const rgb = hexToRgb(hex);
  const lin = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}
function ratio(a, b) {
  const la = luminance(a), lb = luminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

function parseDecls(body) {
  const out = {};
  const re = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;
  let m;
  while ((m = re.exec(body))) out[m[1]] = m[2].trim();
  return out;
}

function analyse(file) {
  const html = readFileSync(join(HERE, file), "utf8");
  const problems = [];
  const styles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");

  // 1. token blocks: the selector must be exactly the attribute selector.
  const blockRe = /(^|[}\s])\[data-theme="(light|dark)"\]\s*\{([^}]*)\}/g;
  const themes = { light: [], dark: [] };
  let m;
  let stripped = styles;
  while ((m = blockRe.exec(styles))) {
    themes[m[2]].push(parseDecls(m[3]));
    stripped = stripped.replace(m[0], m[1]);
  }
  for (const t of ["light", "dark"]) {
    if (themes[t].length !== 1) problems.push(`expected exactly one [data-theme="${t}"] token block, found ${themes[t].length}`);
  }
  const tok = { light: themes.light[0] || {}, dark: themes.dark[0] || {} };
  for (const t of ["light", "dark"]) {
    for (const [k, v] of Object.entries(tok[t])) {
      if (!/^#[0-9a-f]{6}$/i.test(v)) problems.push(`${t} ${k}: value "${v}" is not a 6-digit hex`);
    }
  }
  const lk = Object.keys(tok.light).sort().join(","), dk = Object.keys(tok.dark).sort().join(",");
  if (lk !== dk) {
    const onlyL = Object.keys(tok.light).filter((k) => !(k in tok.dark));
    const onlyD = Object.keys(tok.dark).filter((k) => !(k in tok.light));
    problems.push(`token sets differ between themes (light only: ${onlyL.join(" ") || "none"}; dark only: ${onlyD.join(" ") || "none"})`);
  }
  const rootDecls = {};
  for (const rm of stripped.matchAll(/(^|[}\s]):root\s*\{([^}]*)\}/g)) Object.assign(rootDecls, parseDecls(rm[2]));

  // 2. lint everything outside the token blocks.
  const nonToken = html.replace(styles, stripped);
  const lintRules = [
    [/#[0-9a-f]{3,8}\b(?=[^<>]*[;}"'\s])/gi, "hex colour literal", (s) => /^(#[0-9a-f]{3}|#[0-9a-f]{4}|#[0-9a-f]{6}|#[0-9a-f]{8})$/i.test(s)],
    [/\b(rgba?|hsla?)\(/gi, "rgb/hsl colour function"],
    [/\bopacity\s*:/gi, "opacity"],
    [/color-mix\(/gi, "color-mix()"]
  ];
  // Only CSS contexts are linted for hex: style blocks and style/fill/stroke attributes.
  const cssContexts = [stripped, ...[...html.matchAll(/\b(style|fill|stroke|color)\s*=\s*"([^"]*)"/g)].map((x) => x[2])].join("\n");
  for (const [re, label, guard] of lintRules) {
    const hay = label === "hex colour literal" ? cssContexts : nonToken;
    for (const hit of hay.matchAll(re)) {
      if (guard && !guard(hit[0])) continue;
      problems.push(`${label} outside the token blocks: "${hit[0]}"`);
    }
  }

  // 3. var() references must resolve.
  const defined = new Set([...Object.keys(tok.light), ...Object.keys(rootDecls), "--font-mono"]);
  for (const v of new Set([...html.matchAll(/var\((--[a-z0-9-]+)/gi)].map((x) => x[1]))) {
    if (!defined.has(v)) problems.push(`var(${v}) is referenced but never defined`);
  }

  // 4. declared pairs.
  const pj = /<script type="application\/json" id="contrast-pairs">([\s\S]*?)<\/script>/.exec(html);
  if (!pj) {
    problems.push("no contrast-pairs block");
    return { file, problems, rows: [], fills: [], tok };
  }
  const spec = JSON.parse(pj[1]);
  const rows = [];
  const usedFg = new Set();
  for (const [kind, min] of [["text", TEXT_MIN], ["graphic", GRAPHIC_MIN]]) {
    for (const [fg, bg, note] of spec[kind] || []) {
      if (kind === "text") usedFg.add(fg);
      const row = { kind, fg, bg, note: note || "", min };
      for (const t of ["light", "dark"]) {
        const a = tok[t][fg], b = tok[t][bg];
        if (!a || !b) { problems.push(`${kind} pair ${fg} on ${bg}: undefined token in ${t}`); row[t] = null; continue; }
        row[t] = ratio(a, b);
        if (row[t] < min) problems.push(`${kind} pair ${fg} on ${bg} is ${row[t].toFixed(2)}:1 in ${t} (needs ${min}:1)`);
      }
      rows.push(row);
    }
  }
  for (const k of Object.keys(tok.light)) {
    if (/^--fg\b|^--fg-|-fg$|-fg-/.test(k) && !usedFg.has(k)) problems.push(`text token ${k} appears in no text pair`);
  }

  // 5. status-fill luminance spread.
  const fills = (spec.statusFills || []).map((k) => ({
    k,
    light: tok.light[k] ? luminance(tok.light[k]) : null,
    dark: tok.dark[k] ? luminance(tok.dark[k]) : null
  }));
  for (const f of fills) if (f.light === null || f.dark === null) problems.push(`status fill ${f.k} undefined`);
  return { file, problems, rows, fills, tok };
}

function spread(fills, t) {
  const v = fills.map((f) => f[t]).filter((x) => x !== null).sort((a, b) => a - b);
  if (!v.length) return null;
  let minGap = Infinity;
  for (let i = 1; i < v.length; i++) minGap = Math.min(minGap, v[i] - v[i - 1]);
  return { min: v[0], max: v[v.length - 1], range: v[v.length - 1] - v[0], minGap: v.length > 1 ? minGap : 0 };
}

const results = PAGES.map(analyse);
const fmt = (x) => (x === null || x === undefined ? "—" : x.toFixed(2));
let md = "# Contrast report — TASK-9 round 1\n\n";
md += "Generated by `node contrast.mjs`. Do not edit by hand.\n\n";
md += `Thresholds: text ${TEXT_MIN}:1, graphic (icons, focus rings) ${GRAPHIC_MIN}:1, in both themes.\n\n`;
md += "| Page | Text pairs | Graphic pairs | Lowest text ratio | Problems |\n|---|---|---|---|---|\n";
for (const r of results) {
  const text = r.rows.filter((x) => x.kind === "text");
  const gfx = r.rows.filter((x) => x.kind === "graphic");
  const low = Math.min(...text.flatMap((x) => [x.light, x.dark]).filter((x) => x !== null));
  md += `| ${r.file} | ${text.length} | ${gfx.length} | ${Number.isFinite(low) ? low.toFixed(2) : "—"} | ${r.problems.length} |\n`;
}
for (const r of results) {
  md += `\n## ${r.file}\n\n`;
  if (r.problems.length) md += "**Problems:**\n\n" + r.problems.map((p) => `- ${p}`).join("\n") + "\n\n";
  else md += "No problems.\n\n";
  md += "| Kind | Foreground | Background | Light | Dark | Min | Used for |\n|---|---|---|---|---|---|---|\n";
  for (const x of r.rows) {
    const flag = (v) => (v === null ? "—" : v < x.min ? `**${fmt(v)}**` : fmt(v));
    md += `| ${x.kind} | \`${x.fg}\` | \`${x.bg}\` | ${flag(x.light)} | ${flag(x.dark)} | ${x.min} | ${x.note} |\n`;
  }
  if (r.fills.length) {
    md += "\n**Status-fill relative luminance** (sorted light-theme order):\n\n";
    md += "| Fill token | Light hex | L (light) | Dark hex | L (dark) |\n|---|---|---|---|---|\n";
    for (const f of [...r.fills].sort((a, b) => (a.light ?? 0) - (b.light ?? 0))) {
      md += `| \`${f.k}\` | ${r.tok.light[f.k] || "—"} | ${fmt3(f.light)} | ${r.tok.dark[f.k] || "—"} | ${fmt3(f.dark)} |\n`;
    }
    for (const t of ["light", "dark"]) {
      const s = spread(r.fills, t);
      if (s) md += `\n${t}: L from ${fmt3(s.min)} to ${fmt3(s.max)} (range ${fmt3(s.range)}), smallest step between adjacent fills ${fmt3(s.minGap)}.`;
    }
    md += "\n";
  }
}
function fmt3(x) { return x === null || x === undefined ? "—" : x.toFixed(3); }

writeFileSync(join(HERE, "contrast-report.md"), md);
const total = results.reduce((n, r) => n + r.problems.length, 0);
for (const r of results) {
  console.log(`${r.file}: ${r.rows.length} pairs, ${r.problems.length} problem(s)`);
  for (const p of r.problems) console.log(`  - ${p}`);
}
console.log(total ? `FAIL: ${total} problem(s). See contrast-report.md.` : "PASS: every declared pair meets its threshold in both themes.");
process.exit(total ? 1 : 0);
