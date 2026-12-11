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

export function actor([kind, name, via]) {
  if (kind === "operator")
    return `<span class="actor" data-kind="operator"><span class="sr-only">operator </span><span class="actor-sq" aria-hidden="true">${esc(name[0].toUpperCase())}</span><span class="actor-name">${esc(name)}</span>${via ? `<span class="actor-via">via ${esc(via)}</span>` : ""}</span>`;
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

// ---- Size trend, as built (packages/ui/src/components/ds/size-trend.tsx) ------------------------

/** A small neutral line of recent backup sizes, oldest first, with the newest size as text. */
export function sizeTrend(sizes) {
  if (!sizes.length) return `<span class="muted">-</span>`;
  const W = 64;
  const H = 18;
  const PAD = 2;
  const newest = sizes.at(-1);
  const prev = sizes.length > 1 ? sizes.at(-2) : null;
  const max = Math.max(...sizes);
  const min = Math.min(...sizes);
  const span = max - min || 1;
  const x = (i) => (sizes.length === 1 ? W / 2 : PAD + (i * (W - 2 * PAD)) / (sizes.length - 1));
  const y = (v) => H - PAD - ((v - min) * (H - 2 * PAD)) / span;
  const pts = sizes.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const dir = prev === null || newest === prev ? "steady" : newest > prev ? "up" : "down";
  return `<span class="size-trend"><svg role="img" aria-label="Size of the last ${sizes.length} backups, ${dir}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><polyline points="${pts}"/><circle cx="${x(sizes.length - 1).toFixed(1)}" cy="${y(newest).toFixed(1)}" r="2"/></svg><span class="mono">${newest.toFixed(1)} GiB</span></span>`;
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
  const link = r.go
    ? go(r.go, "Open", { cls: "tl-link", attrs: `aria-label="Open: ${esc(r.text)}"` })
    : "";
  return `<li class="tl-row"${r.on ? ` data-on="${r.on}"` : ""}><time class="mono tl-time">${r.day ? `<span class="tl-day">${r.day}</span> ` : ""}${r.time}</time><span class="tl-actor">${actor(r.actor)}</span><span class="tl-kind">${icon(r.kind)}</span><span class="tl-text">${esc(r.text)}</span><span class="tl-end">${r.pill ? flag(r.pill) : ""}${link}</span></li>`;
}

export function timelineGroup(g, link = "") {
  return `<li class="tl-group"><div class="tl-group-head">${pill("Incident", g.state)}<span class="strong">Incident: ${esc(g.title)}</span><span class="muted">${g.since} to now, ${g.duration}, ${g.rows.length} events</span><span class="grow"></span>${link}</div><ol class="tl-list">${g.rows.map(timelineRow).join("")}</ol></li>`;
}

export const timelineList = (rows, incidentLink) =>
  `<ol class="tl-list">${rows.map((r) => (r.incident ? timelineGroup(r.incident, incidentLink) : timelineRow(r))).join("")}</ol>`;

// ---- Tool row -----------------------------------------------------------------------------------

/** How an effect class is marked. `read` carries no mark. `run` is not classified by the proposal. */
export const EFFECT = {
  read: { icon: "eye", note: "", sr: "read" },
  ui: { icon: "group", note: "this view", sr: "acts on this view, writes nothing" },
  record: { icon: "check", note: "asks first", sr: "writes a record after you confirm" },
  change: { icon: "pencil", note: "makes a plan", sr: "makes a plan" },
  run: { icon: "run", note: "starts a run", sr: "starts an agent run" },
};

export function toolRow(c, i, planLink = "") {
  const fx = c.effect ?? (c.write ? "change" : "read");
  const e = EFFECT[fx];
  const mode = `<span class="tool-mode" data-mode="${fx}" title="${e.sr}">${icon(e.icon)}<span class="sr-only">${e.sr}</span></span>`;
  return `<li class="tool-row"><div class="tool-head"><span class="mono tool-n">${i + 1}</span>${mode}<span class="mono tool-name">${esc(c.tool)}</span><span class="mono tool-args">${esc(c.args)}</span><span class="mono tool-ms">${c.ms}</span></div><p class="tool-result">${esc(c.result)}${fx === "change" ? ` ${planLink}` : ""}</p><details class="tool-raw"><summary>Raw result</summary><pre class="mono">${esc(c.raw)}</pre></details></li>`;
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
  if (s.kind === "live")
    return `<div class="hc-head">${pill("Citation", c.state)}<span class="mono muted">${h}</span><span class="hc-live">tool result</span></div><p class="hc-line mono">${esc(s.tool)}, ${esc(s.target)}, ${esc(s.updated)}</p><blockquote class="excerpt mono">${esc(c.snippet)}</blockquote><dl class="facts"><dt>Capability</dt><dd class="mono">${esc(s.tool)}</dd><dt>Target</dt><dd class="mono">${esc(s.target)}</dd><dt>Read</dt><dd class="mono">${esc(s.updated)}</dd><dt>Freshness</dt><dd class="fresh">${freshHtml(c)}</dd></dl>`;
  return `<div class="hc-head">${pill("Citation", c.state)}<span class="mono muted">${h}</span></div><blockquote class="excerpt mono">${esc(c.snippet)}</blockquote><dl class="facts"><dt>Source</dt><dd class="mono">${esc(s.label)}${esc(c.loc)}</dd><dt>Version</dt><dd class="mono">${s.version ?? "live"}</dd><dt>${s.kind === "live" ? "Read" : "Last updated"}</dt><dd class="mono">${esc(s.updated)}</dd><dt>Freshness</dt><dd class="fresh">${freshHtml(c)}</dd></dl>`;
}

export function chip(h, c) {
  const s = findState("Citation", c.state);
  return `<button type="button" class="chip" data-cite="${h}" data-hue="${s.hue}" data-rung="${s.rung}"${s.dashed ? " data-dashed" : ""} aria-haspopup="dialog">${icon(s.icon)}<span>${h}</span><span class="sr-only"> ${s.label}, citation</span></button><template class="card-src">${cardHtml(h, c)}</template>`;
}

export function answer(a) {
  return `<div class="answer">${a.sentences
    .map(
      (sn) => `<span>${esc(sn.text)}${sn.cites.map((h) => chip(h, a.cites[h])).join("")} </span>`,
    )
    .join("")}</div>`;
}

export function sourcesSummary(a) {
  const counts = {};
  for (const c of Object.values(a.cites)) counts[c.state] = (counts[c.state] ?? 0) + 1;
  const tally = Object.entries(counts)
    .map(([s, k]) => pill("Citation", s, { count: k }))
    .join("");
  const all = Object.values(a.cites).map((c) => c.source);
  const uniq = (l) => [...new Set(l)];
  const lives = uniq(all.filter((s) => s.kind === "live").map((s) => s.tool));
  const docs = uniq(all.filter((s) => s.kind !== "live").map((s) => s.label.split("/").pop()));
  const part = (k, l) =>
    l.length
      ? `<span class="ss-part"><span class="ss-k">${k}</span> ${l.map(esc).join(", ")}</span>`
      : "";
  return `<div class="sources-summary"><span class="ss-label">Sources</span><span class="ss-list">${part("Live", lives)}${part("Documents", docs)}</span><span class="tally">${tally}</span></div>`;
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
