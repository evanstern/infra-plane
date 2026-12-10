#!/usr/bin/env node
// check-tokens.mjs — the Signal design-system gate (spec 002, FR-003, FR-005, FR-006, FR-007, FR-011).
//
// A port of the round-1 contrast.mjs, extended. It reads:
//   packages/ui/src/styles/tokens.css       the two hex-only [data-theme] blocks
//   packages/ui/src/styles/contrast-pairs.json declared text and graphic pairs, the rungs, the rung gaps
//   packages/ui/src/lib/states.ts           the state table
// and fails when any of these is true:
//   1. a theme block is missing, holds a non-hex value, or the two themes define different tokens;
//   2. a declared text pair is below 4.5:1, or a graphic pair below 3:1, in either theme;
//   3. adjacent rungs fall below 1.4:1, or pale and solid below 2.5:1, in either theme;
//   4. the state table breaks a rule (rungs per family, states per rung, icon clash, reserved hues,
//      a pill pair that is undefined or undeclared);
//   5. an amber (warn) token is used outside the files allowed to use it;
//   6. a colour literal appears outside tokens.css, or a var() names an undefined token.
// It writes a Markdown report and exits 1 on any failure.
//
// Usage: node scripts/check-tokens.mjs [--report <path>] [--no-report]

import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const UI = join(ROOT, "packages/ui/src");
const APP = join(ROOT, "apps/web/app");
const TOKENS_CSS = join(UI, "styles/tokens.css");
const PAIRS_JSON = join(UI, "styles/contrast-pairs.json");
const STATES_TS = join(UI, "lib/states.ts");
const DEFAULT_REPORT = join(ROOT, "docs/design/design-system/token-check-report.md");

const TEXT_MIN = 4.5;
const GRAPHIC_MIN = 3.0;
const THEMES = ["light", "dark"];

const args = process.argv.slice(2);
const reportPath = args.includes("--no-report")
  ? null
  : args.includes("--report")
    ? args[args.indexOf("--report") + 1]
    : DEFAULT_REPORT;

// ---------- colour maths ----------

function hexToRgb(hex) {
  const h = hex.replace("#", "").toLowerCase();
  if (!/^[0-9a-f]{6}$/.test(h)) return null;
  return [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16) / 255);
}
function luminance(hex) {
  const lin = hexToRgb(hex).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}
function ratio(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}
const fmt = (x) => (x === null || x === undefined ? "n/a" : x.toFixed(2));
const fmt3 = (x) => (x === null || x === undefined ? "n/a" : x.toFixed(3));

// ---------- file helpers ----------

function parseDecls(body) {
  const out = {};
  for (const m of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) out[m[1]] = m[2].trim();
  return out;
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "+types" || name.startsWith(".")) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(css|ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

const problems = [];
const fail = (msg) => problems.push(msg);
const repoPath = (p) => relative(ROOT, p).split("\\").join("/");

// ---------- 1. token blocks ----------

const css = readFileSync(TOKENS_CSS, "utf8");
const tok = { light: {}, dark: {} };
for (const t of THEMES) {
  const re = new RegExp(`\\[data-theme="${t}"\\]\\s*\\{([^}]*)\\}`, "g");
  const found = [...css.matchAll(re)];
  if (found.length !== 1) {
    fail(`expected exactly one [data-theme="${t}"] block in tokens.css, found ${found.length}`);
    continue;
  }
  tok[t] = parseDecls(found[0][1]);
  for (const [k, v] of Object.entries(tok[t])) {
    if (!/^#[0-9a-f]{6}$/i.test(v)) fail(`${t} ${k}: value "${v}" is not a 6-digit hex`);
  }
}
{
  const onlyL = Object.keys(tok.light).filter((k) => !(k in tok.dark));
  const onlyD = Object.keys(tok.dark).filter((k) => !(k in tok.light));
  if (onlyL.length || onlyD.length) {
    fail(
      `token sets differ between themes (light only: ${onlyL.join(" ") || "none"}; dark only: ${onlyD.join(" ") || "none"})`,
    );
  }
}
// With no data-theme attribute the light tokens apply, and the dark tokens under a dark system
// preference. The light fallback rides the light block's selector; the dark fallback is a copy
// of the dark block, and must stay identical to it.
if (!/:root:not\(\[data-theme\]\)\s*,\s*\[data-theme="light"\]\s*\{/.test(css)) {
  fail(
    "the light block must also match :root:not([data-theme]) so an unthemed page gets light tokens",
  );
}
{
  const fb = css.match(
    /@media \(prefers-color-scheme: dark\)\s*\{\s*:root:not\(\[data-theme\]\)\s*\{([^}]*)\}\s*\}/,
  );
  if (!fb) {
    fail(
      "tokens.css has no dark fallback under @media (prefers-color-scheme: dark) for :root:not([data-theme])",
    );
  } else {
    const copy = parseDecls(fb[1]);
    const same =
      Object.keys(copy).length === Object.keys(tok.dark).length &&
      Object.entries(tok.dark).every(([k, v]) => copy[k] === v);
    if (!same) fail('the attribute-less dark fallback differs from the [data-theme="dark"] block');
  }
}
const hasTok = (t, k) => typeof tok[t][k] === "string" && hexToRgb(tok[t][k]) !== null;

// ---------- 2. declared pairs ----------

const spec = JSON.parse(readFileSync(PAIRS_JSON, "utf8"));
const rows = [];
const usedFg = new Set();
for (const [kind, min] of [
  ["text", TEXT_MIN],
  ["graphic", GRAPHIC_MIN],
]) {
  for (const [fg, bg, note] of spec[kind] ?? []) {
    if (kind === "text") usedFg.add(fg);
    const row = { kind, fg, bg, note: note ?? "", min };
    for (const t of THEMES) {
      if (!hasTok(t, fg) || !hasTok(t, bg)) {
        fail(`${kind} pair ${fg} on ${bg}: undefined token in ${t}`);
        row[t] = null;
        continue;
      }
      row[t] = ratio(tok[t][fg], tok[t][bg]);
      if (row[t] < min) {
        fail(`${kind} pair ${fg} on ${bg} is ${fmt(row[t])}:1 in ${t} (needs ${min}:1)`);
      }
    }
    rows.push(row);
  }
}
for (const k of Object.keys(tok.light)) {
  if ((/^--fg(-|$)/.test(k) || /-fg$/.test(k)) && !usedFg.has(k)) {
    fail(`text token ${k} appears in no text pair`);
  }
}
const declaredText = new Set((spec.text ?? []).map(([fg, bg]) => `${fg}|${bg}`));

// ---------- 3. rung gaps ----------

const gaps = [];
{
  const { pale = [], mid = [], solid = [] } = spec.rungs ?? {};
  const { adjacent = 1.4, paleToSolid = 2.5 } = spec.rungGaps ?? {};
  const cases = [
    ["pale to mid", pale, mid, adjacent],
    ["mid to solid", mid, solid, adjacent],
    ["pale to solid", pale, solid, paleToSolid],
  ];
  for (const t of THEMES) {
    for (const [name, as, bs, min] of cases) {
      let worst = { r: Number.POSITIVE_INFINITY, a: "", b: "" };
      let n = 0;
      for (const a of as) {
        for (const b of bs) {
          if (!hasTok(t, a) || !hasTok(t, b)) {
            fail(`rung token ${a} or ${b} is undefined in ${t}`);
            continue;
          }
          n += 1;
          const r = ratio(tok[t][a], tok[t][b]);
          if (r < worst.r) worst = { r, a, b };
        }
      }
      gaps.push({ theme: t, name, n, min, worst });
      if (n > 0 && worst.r < min) {
        fail(
          `rung gap ${name} in ${t} is ${fmt(worst.r)}:1 (${worst.a} / ${worst.b}); needs ${min}:1`,
        );
      }
    }
  }
}

// ---------- 4. the state table ----------

let STATES = [];
let pillToken = () => "";
try {
  const mod = await import(pathToFileURL(STATES_TS).href);
  STATES = mod.STATES;
  pillToken = mod.pillToken;
} catch (err) {
  fail(`could not load lib/states.ts: ${err instanceof Error ? err.message : String(err)}`);
}

const familyStats = new Map();
{
  const seen = new Set();
  for (const s of STATES) {
    const key = `${s.family}:${s.state}`;
    if (seen.has(key)) fail(`state table: duplicate entry ${key}`);
    seen.add(key);
    if (!s.label?.trim()) fail(`state table: ${key} has no label`);
    if (!s.icon) fail(`state table: ${key} has no icon`);

    const fam = familyStats.get(s.family) ?? { rungs: new Map() };
    const onRung = fam.rungs.get(s.rung) ?? [];
    onRung.push(s);
    fam.rungs.set(s.rung, onRung);
    familyStats.set(s.family, fam);

    // The pill's colour pair must exist in both themes and be declared in contrast-pairs.json.
    const base = pillToken(s.hue, s.rung);
    for (const t of THEMES) {
      for (const suffix of ["bg", "fg"]) {
        if (!hasTok(t, `--${base}-${suffix}`)) {
          fail(`state table: ${key} needs --${base}-${suffix}, undefined in ${t}`);
        }
      }
    }
    if (!declaredText.has(`--${base}-fg|--${base}-bg`)) {
      fail(`state table: ${key} uses --${base}-fg on --${base}-bg, which no text pair declares`);
    }
  }
}
for (const [family, { rungs }] of familyStats) {
  // Rule 1: at least two rungs per family.
  if (rungs.size < 2) fail(`state table rule 1: family ${family} uses only ${rungs.size} rung`);
  for (const [rung, list] of rungs) {
    // Rule 2: no rung holds more than three states of one family.
    if (list.length > 3) {
      fail(`state table rule 2: family ${family} has ${list.length} states on the ${rung} rung`);
    }
    // Rule 3: states that share a rung differ in icon.
    const byIcon = new Map();
    for (const s of list) {
      byIcon.set(s.icon, [...(byIcon.get(s.icon) ?? []), s.state]);
    }
    for (const [icon, states] of byIcon) {
      if (states.length > 1) {
        fail(
          `state table rule 3: ${family} states ${states.join(", ")} share the ${rung} rung and the icon ${icon}`,
        );
      }
    }
  }
}
// Rule 4: reserved hues.
const reserved = spec.reservedHues ?? {};
for (const [hue, { states: allowed }] of Object.entries(reserved)) {
  for (const s of STATES) {
    if (s.hue === hue && !allowed.includes(s.state)) {
      fail(`state table rule 4: ${s.family}:${s.state} uses the reserved ${hue} hue`);
    }
  }
}
if (reserved.warn) {
  for (const s of STATES) {
    if (reserved.warn.states.includes(s.state) && s.hue !== "warn") {
      fail(`state table rule 4: ${s.family}:${s.state} is destructive and must use the warn hue`);
    }
  }
}

// ---------- 5 and 6. source scans ----------

// Both the UI package and the web app are scanned.
const files = [...walk(UI), ...walk(APP)];
const sources = files.map((f) => ({ file: f, rel: repoPath(f), text: readFileSync(f, "utf8") }));

// Amber tokens may appear only in files that deal with destructive state.
const warnAllowed = new Set(reserved.warn?.files ?? []);
const WARN_USE = /[a-z0-9-]*\bwarn[a-z0-9-]*/gi;
for (const s of sources) {
  if (warnAllowed.has(s.rel)) continue;
  // Strip comments: prose may name the hue.
  const code = s.text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  const hit = [...code.matchAll(WARN_USE)].find((m) => /(?:^|-)warn(?:-|$)/.test(m[0]));
  if (hit) fail(`reservation: ${s.rel} uses the amber "${hit[0]}" token but may not`);
}

// Colour literals outside tokens.css.
const LITERALS = [
  [/(?<![\w&/])#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/gi, "hex colour literal"],
  [/\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\(/gi, "colour function"],
  [/color-mix\(/gi, "color-mix()"],
];
for (const s of sources) {
  if (s.file === TOKENS_CSS) continue;
  for (const [re, label] of LITERALS) {
    for (const m of s.text.matchAll(re)) {
      fail(`literal: ${s.rel} has a ${label} outside tokens.css: "${m[0]}"`);
    }
  }
}

// var() must name a defined property.
const defined = new Set();
for (const s of sources) {
  for (const m of s.text.matchAll(/(--[a-z0-9-]+)\s*:/gi)) defined.add(m[1]);
  // React inline styles: { "--name": value } or { ["--name" as string]: value }.
  for (const m of s.text.matchAll(/["'](--[a-z0-9-]+)["']\s*(?:as\s+\w+\s*)?\]?\s*:/gi)) {
    defined.add(m[1]);
  }
}
const FRAMEWORK_VAR = /^--(tw-|radix-|spacing$|default-|container-|ease-|animate-|breakpoint-)/;
for (const s of sources) {
  for (const m of s.text.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)) {
    if (!defined.has(m[1]) && !FRAMEWORK_VAR.test(m[1])) {
      fail(`var: ${s.rel} references ${m[1]}, which no file defines`);
    }
  }
}

// ---------- report ----------

let md = "# Token check report\n\n";
md += "Generated by `node scripts/check-tokens.mjs`. Do not edit by hand.\n\n";
md += `Thresholds: text ${TEXT_MIN}:1, graphic ${GRAPHIC_MIN}:1, both themes. Rung gaps: adjacent `;
md += `${spec.rungGaps?.adjacent ?? 1.4}:1, pale to solid ${spec.rungGaps?.paleToSolid ?? 2.5}:1.\n\n`;
const text = rows.filter((r) => r.kind === "text");
const lowText = Math.min(...text.flatMap((r) => THEMES.map((t) => r[t])).filter((x) => x !== null));
md += `Result: ${problems.length ? `**FAIL**, ${problems.length} problem(s)` : "**PASS**"}. `;
md += `${text.length} text pairs (lowest ${fmt(lowText)}:1), ${rows.length - text.length} graphic pairs, `;
md += `${STATES.length} state entries in ${familyStats.size} families, ${sources.length} source files scanned.\n\n`;
if (problems.length) md += `## Problems\n\n${problems.map((p) => `- ${p}`).join("\n")}\n\n`;

md += "## Rung gaps\n\nWorst case across every hue pair, by luminance contrast ratio.\n\n";
md += "| Theme | Gap | Pairs | Minimum | Worst | Worst pair |\n|---|---|---|---|---|---|\n";
for (const g of gaps) {
  md += `| ${g.theme} | ${g.name} | ${g.n} | ${g.min}:1 | ${fmt(g.worst.r)}:1 | \`${g.worst.a}\` / \`${g.worst.b}\` |\n`;
}

md += "\n## Fills by rung\n\n| Theme | Rung | Token | Hex | Luminance |\n|---|---|---|---|---|\n";
for (const t of THEMES) {
  for (const rung of ["pale", "mid", "solid"]) {
    for (const k of spec.rungs?.[rung] ?? []) {
      if (hasTok(t, k))
        md += `| ${t} | ${rung} | \`${k}\` | ${tok[t][k]} | ${fmt3(luminance(tok[t][k]))} |\n`;
    }
  }
}

md +=
  "\n## State table\n\n| Family | State | Icon | Hue | Rung | Pill pair |\n|---|---|---|---|---|---|\n";
for (const s of STATES) {
  md += `| ${s.family} | ${s.state} | ${s.icon} | ${s.hue} | ${s.rung} | \`--${pillToken(s.hue, s.rung)}-*\` |\n`;
}

md +=
  "\n## Declared pairs\n\n| Kind | Foreground | Background | Light | Dark | Min | Used for |\n|---|---|---|---|---|---|---|\n";
for (const r of rows) {
  const flag = (v) => (v === null ? "n/a" : v < r.min ? `**${fmt(v)}**` : fmt(v));
  md += `| ${r.kind} | \`${r.fg}\` | \`${r.bg}\` | ${flag(r.light)} | ${flag(r.dark)} | ${r.min} | ${r.note} |\n`;
}

if (reportPath) writeFileSync(reportPath, md);
console.log(
  problems.length
    ? `FAIL: ${problems.length} problem(s)\n${problems.map((p) => `  - ${p}`).join("\n")}`
    : `PASS: ${rows.length} pairs, ${gaps.length} rung-gap checks, ${STATES.length} state entries, ${sources.length} files scanned.`,
);
process.exit(problems.length ? 1 : 0);
