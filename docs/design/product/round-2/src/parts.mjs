// Components shared by the hybrid and by the overview's design-system section (from round 1).
import { icon } from "./icons.mjs";
import { findState } from "./states.mjs";

export { icon };

export const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

let n = 0;
export const uid = (p = "id") => `${p}-${++n}`;

// ---- Status pill and coverage cell ---------------------------------------------------------------

/** One status pill: icon plus label, hue and rung from the state table. `compact` is the coverage cell. */
export function pill(family, state, opts = {}) {
  const s = findState(family, state);
  const attrs = `data-family="${family}" data-state="${state}" data-hue="${s.hue}" data-rung="${s.rung}"${s.dashed ? " data-dashed" : ""}`;
  const text = `${opts.count !== undefined ? `${opts.count} ` : ""}${s.label}${opts.detail ? `: ${esc(opts.detail)}` : ""}`;
  if (opts.compact) {
    const name = `${opts.name ?? family}: ${text}`;
    return `<span class="pill compact" ${attrs} role="img" aria-label="${esc(name)}" title="${esc(name)}">${icon(s.icon)}</span>`;
  }
  return `<span class="pill" ${attrs}>${icon(s.icon)}${text}</span>`;
}
export const flag = (f, opts = {}) => pill(f[0], f[1], { detail: f[2], ...opts });

// ---- Actor tag (as built: square, hexagon, dashed circle) ---------------------------------------

export function actor([kind, name]) {
  if (kind === "operator")
    return `<span class="actor" data-kind="operator"><span class="sr-only">operator </span><span class="actor-sq" aria-hidden="true">${esc(name[0].toUpperCase())}</span><span class="actor-name">${esc(name)}</span></span>`;
  if (kind === "agent")
    return `<span class="actor" data-kind="agent"><span class="sr-only">agent </span>${icon("hexagon", "actor-ic")}<span class="actor-name">${esc(name)}</span></span>`;
  return `<span class="actor" data-kind="anonymous">${icon("CircleDashed", "actor-ic anon")}<span class="actor-name">${esc(name)}</span></span>`;
}

// ---- Links between the screens (fragment only: the review viewer passes no query string) -------------------------------------------------------------

/** A link to another screen of the mock-up. */
export const go = (screen, label, opts = {}) =>
  `<a href="#${screen}${opts.item ? `-${opts.item}` : ""}" data-go="${screen}"${opts.item ? ` data-item="${opts.item}"` : ""}${opts.cls ? ` class="${opts.cls}"` : ""}${opts.attrs ? ` ${opts.attrs}` : ""}>${label}</a>`;

/** A link the mock-up does not follow. */
export const inert = (label, cls = "") =>
  `<a href="#" data-inert${cls ? ` class="${cls}"` : ""}>${label}</a>`;

/** An entity name: photos has a page in the mock-up, the others do not. */
export const ent = (name, kind) => {
  const body = `${kind ? icon(kind) : ""}<span class="mono">${esc(name)}</span>`;
  return name === "photos" ? go("service", body, { cls: "ent" }) : inert(body, "ent");
};

// ---- Sparkline -----------------------------------------------------------------------------------

/** One series in the accent, a dashed forecast, a threshold line in neutral, the last value as text. */
export function sparkline(sp, label = "Size trend") {
  const W = 96;
  const H = 24;
  const all = [...sp.values, ...(sp.forecast ?? []), ...(sp.threshold ? [sp.threshold] : [])];
  const min = Math.min(...all);
  const max = Math.max(...all);
  const span = max - min || 1;
  const total = sp.values.length + (sp.forecast ? sp.forecast.length - 1 : 0);
  const x = (i) => +(2 + (i * (W - 4)) / (total - 1)).toFixed(1);
  const y = (v) => +(H - 3 - ((v - min) / span) * (H - 6)).toFixed(1);
  const line = sp.values.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  const li = sp.values.length - 1;
  const fc = sp.forecast
    ? `<polyline class="sp-forecast" points="${sp.forecast.map((v, i) => `${x(li + i)},${y(v)}`).join(" ")}"/>`
    : "";
  const th = sp.threshold
    ? `<line class="sp-threshold" x1="0" x2="${W}" y1="${y(sp.threshold)}" y2="${y(sp.threshold)}"/>`
    : "";
  const first = sp.values[0];
  const last = sp.values[li];
  const trend = last > first * 1.02 ? "rising" : last < first * 0.98 ? "falling" : "flat";
  const name = `${label}: ${sp.last}, ${trend}${sp.note ? `; forecast ${sp.note}` : ""}`;
  return `<span class="spark"><svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(name)}">${th}<polyline class="sp-line" points="${line}"/>${fc}<circle class="sp-dot" cx="${x(li)}" cy="${y(last)}" r="2"/></svg><span class="mono spark-val">${esc(sp.last)}</span></span>`;
}

// ---- Age meter -----------------------------------------------------------------------------------

/** A fact's age against its limit, with the Proof age pill. */
export function ageMeter(p) {
  if (p.age === undefined) return `<span class="age">${pill("Proof age", p.state)}</span>`;
  const scale = Math.max(p.age, p.limit) * 1.12;
  const fill = Math.round((p.age / scale) * 100);
  const mark = Math.round((p.limit / scale) * 100);
  return `<span class="age"><span class="age-bar" data-over="${p.age > p.limit}" aria-hidden="true"><span class="age-fill" style="width:${fill}%"></span><span class="age-limit" style="left:${mark}%"></span></span><span class="mono age-val">${p.age} d / ${p.limit} d</span>${pill("Proof age", p.state)}</span>`;
}

// ---- Diff view -----------------------------------------------------------------------------------

const DIFF_KIND = { "+": "add", "-": "del", " ": "ctx", h: "hunk" };
const DIFF_SR = { "+": "added: ", "-": "removed: ", " ": "", h: "" };
/** Unified diff. Added lines on the ok tint; removed lines on the neutral pill pair, struck through. */
export function diffView(d, caption = "Change", cls = "") {
  const rows = d.lines
    .map(
      ([t, text]) =>
        `<div class="dl" data-t="${DIFF_KIND[t]}"><span class="dg" aria-hidden="true">${t === "-" ? "−" : t === "h" ? "" : t}</span><span class="dt">${DIFF_SR[t] ? `<span class="sr-only">${DIFF_SR[t]}</span>` : ""}${esc(text.match(/^\s*/)[0])}<span class="dx">${esc(text.trimStart())}</span></span></div>`,
    )
    .join("");
  return `<figure class="diff${cls ? ` ${cls}` : ""}"><figcaption><span>${caption}</span><span class="mono">${esc(d.file)}</span></figcaption><div class="diff-body mono" tabindex="0" role="group" aria-label="Diff of ${esc(d.file)}"><div class="diff-lines">${rows}</div></div></figure>`;
}

// ---- Timeline row and incident group -------------------------------------------------------------

export function timelineRow(r) {
  const link = r.go ? go(r.go, "Open", { cls: "tl-link", attrs: `aria-label="Open: ${esc(r.text)}"` }) : "";
  return `<li class="tl-row"${r.on ? ` data-on="${r.on}"` : ""}><time class="mono tl-time">${r.day ? `<span class="tl-day">${r.day}</span> ` : ""}${r.time}</time><span class="tl-actor">${actor(r.actor)}</span><span class="tl-kind">${icon(r.kind)}</span><span class="tl-text">${esc(r.text)}</span><span class="tl-end">${r.pill ? flag(r.pill) : ""}${link}</span></li>`;
}

export function timelineGroup(g, link = "") {
  return `<li class="tl-group"><div class="tl-group-head">${pill("Incident", g.state)}<span class="strong">Incident: ${esc(g.title)}</span><span class="muted">${g.since} to now, ${g.duration}, ${g.rows.length} events</span><span class="grow"></span>${link}</div><ol class="tl-list">${g.rows.map(timelineRow).join("")}</ol></li>`;
}

export const timelineList = (rows, incidentLink) =>
  `<ol class="tl-list">${rows.map((r) => (r.incident ? timelineGroup(r.incident, incidentLink) : timelineRow(r))).join("")}</ol>`;

// ---- Tool-call row -------------------------------------------------------------------------------

export function toolRow(c, i, planLink = "") {
  const mode = c.view
    ? `<span class="tool-mode" data-mode="view" title="View action: changes this view only, reversible">${icon("group")}<span class="sr-only">view action</span></span>`
    : c.write
    ? `<span class="tool-mode" data-mode="write" title="Write proposal: becomes a plan">${icon("pencil")}<span class="sr-only">write proposal</span></span>`
    : `<span class="tool-mode" data-mode="read" title="Read-only">${icon("eye")}<span class="sr-only">read-only</span></span>`;
  return `<li class="tool-row"><div class="tool-head"><span class="mono tool-n">${i + 1}</span>${mode}<span class="mono tool-name">${esc(c.tool)}</span><span class="mono tool-args">${esc(c.args)}</span><span class="mono tool-ms">${c.ms}</span></div><p class="tool-result">${esc(c.result)}${c.write ? ` ${planLink}` : ""}</p><details class="tool-raw"><summary>Raw result</summary><pre class="mono">${esc(c.raw)}</pre></details></li>`;
}

// ---- Entity header -------------------------------------------------------------------------------

export function entityHeader(e) {
  const crumbs = e.crumbs
    .map((c) => `<li>${c}</li>`)
    .join(`<li aria-hidden="true" class="sep">/</li>`);
  return `<header class="entity-head"><div class="eh-main"><span class="eh-kind" title="${esc(e.kindLabel)}">${icon(e.kind)}<span class="sr-only">${esc(e.kindLabel)}</span></span><div class="eh-names"><h1 class="mono">${esc(e.name)}</h1><nav aria-label="Location"><ol class="crumbs mono">${crumbs}</ol></nav></div></div><div class="eh-pills">${e.pills.join("")}</div><div class="eh-actions">${e.actions.join("")}</div></header>`;
}

// ---- Blast radius list ---------------------------------------------------------------------------

export function blastList(items) {
  return `<ul class="blast">${items
    .map(
      (b) =>
        `<li><span class="blast-ent">${ent(b.name, b.kind)}</span><span class="blast-rel">${esc(b.relation)}</span><span class="blast-effect">${esc(b.effect ?? "")}</span></li>`,
    )
    .join("")}</ul>`;
}

// ---- Citation chip and cited answer (as in the Ask screen) --------------------------------------

function freshHtml(c) {
  const s = c.source;
  if (s.kind === "live") return `<span class="muted">Read live, ${esc(s.updated)}</span>`;
  if (s.version !== s.current)
    return `${pill("Marker", "stale-data")}<span class="muted">cited ${s.version}, now ${s.current}</span>`;
  return `<span class="muted">Current: ${s.version}, ${esc(s.updated)}</span>`;
}

function cardHtml(h, c) {
  const s = c.source;
  return `<div class="hc-head">${pill("Citation", c.state)}<span class="mono muted">${h}</span></div><blockquote class="excerpt mono">${esc(c.snippet)}</blockquote><dl class="facts"><dt>Source</dt><dd class="mono">${esc(s.label)}${esc(c.loc)}</dd><dt>Version</dt><dd class="mono">${s.version ?? "live"}</dd><dt>${s.kind === "live" ? "Read" : "Last updated"}</dt><dd class="mono">${esc(s.updated)}</dd><dt>Freshness</dt><dd class="fresh">${freshHtml(c)}</dd></dl>`;
}

export function chip(h, c) {
  const s = findState("Citation", c.state);
  return `<button type="button" class="chip" data-cite="${h}" data-hue="${s.hue}" data-rung="${s.rung}"${s.dashed ? " data-dashed" : ""} aria-haspopup="dialog">${icon(s.icon)}<span>${h}</span><span class="sr-only"> ${s.label}, citation</span></button><template class="card-src">${cardHtml(h, c)}</template>`;
}

export function answer(a) {
  return `<div class="answer">${a.sentences
    .map((sn) => `<span>${esc(sn.text)}${sn.cites.map((h) => chip(h, a.cites[h])).join("")} </span>`)
    .join("")}</div>`;
}

export function sourcesSummary(a) {
  const counts = {};
  for (const c of Object.values(a.cites)) counts[c.state] = (counts[c.state] ?? 0) + 1;
  const tally = Object.entries(counts)
    .map(([s, k]) => pill("Citation", s, { count: k }))
    .join("");
  return `<div class="sources-summary"><span class="ss-label">Sources</span><span class="ss-list">${a.sources.map(esc).join(", ")}</span><span class="tally">${tally}</span></div>`;
}

// ---- Small layout helpers ------------------------------------------------------------------------

export function card(title, body, opts = {}) {
  const id = uid("h");
  return `<section class="card${opts.cls ? ` ${opts.cls}` : ""}" aria-labelledby="${id}"><header class="card-head"><h2 id="${id}">${title}</h2>${opts.meta ? `<span class="muted card-meta">${opts.meta}</span>` : ""}<span class="grow"></span>${opts.link ?? ""}</header><div class="card-body${opts.flush ? " flush" : ""}">${body}</div></section>`;
}

export const crumbs = (items) =>
  `<nav aria-label="Breadcrumb" class="page-crumbs"><ol class="crumbs">${items.map((c) => `<li>${c}</li>`).join(`<li aria-hidden="true" class="sep">/</li>`)}</ol></nav>`;

export const pageHead = (title, sub = "", extra = "") =>
  `<div class="page-head"><div><h1>${title}</h1>${sub ? `<p class="muted">${sub}</p>` : ""}</div>${extra}</div>`;

export const kbd = (k) => `<kbd>${k}</kbd>`;
