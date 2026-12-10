// HTML renderers shared by the three options. The options differ in layout only: every function
// here emits the same chip, badge, wording and anatomy; only the wrappers at the bottom differ.
import { CURRENT_TITLE, HISTORY, STATE_KEYS, STATE_LABELS, STATE_TURNS } from "./fixture.mjs";

const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

// Lucide drawings (24-unit grid, 2px stroke) for the four citation states plus helpers.
const PATHS = {
  supported: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  unsupported: '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>',
  checking: '<path d="M21 12a9 9 0 1 1-6.219-8.56"/>',
  stale: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  "not-verified":
    '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  "stale-data":
    '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  down: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  send: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
  pane: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M15 3v18"/>',
  rail: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
};

const icon = (key, cls = "") =>
  `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[key]}</svg>`;

const LABEL = {
  supported: "supported",
  unsupported: "unsupported",
  checking: "checking",
  stale: "stale",
  "not-verified": "not verified",
  "stale-data": "stale data",
};

const badge = (state) =>
  `<span class="badge" data-slot="status-badge" data-state="${state}">${icon(state)}${LABEL[state]}</span>`;

const chip = (c, opt) =>
  `<button type="button" class="chip" data-slot="inline-citation" data-cite="${c.handle}" data-state="${c.state}">${icon(c.state)}<span>${c.handle}</span><span class="sr-only"> ${LABEL[c.state]}</span></button>${opt === "c" ? `<template class="card-src">${cardHtml(c)}</template>` : ""}`;

/** Freshness of one citation: what version it cited and what the source says now. */
function freshHtml(c, streaming) {
  const s = c.source;
  if (streaming) return `<span class="fresh-text">Freshness: pending</span>`;
  if (s.kind === "live")
    return `<span class="fresh-text">Read live, as of ${esc(s.updated.replace("as of ", ""))}</span>`;
  if (c.state === "stale" || (s.version && s.current && s.version !== s.current)) {
    return `${badge("stale-data")}<span class="fresh-text">cited ${s.version}, now ${s.current}</span>`;
  }
  return `<span class="fresh-text">Current: ${s.version}, ${esc(s.updated)}</span>`;
}

function noteHtml(c) {
  if (c.state === "unsupported" && c.reason)
    return `<p class="cite-note">Not supported: ${esc(c.reason)}.</p>`;
  if (c.state === "not-verified" && c.reason)
    return `<p class="cite-note">Not verified: ${esc(c.reason)}.</p>`;
  if (c.state === "stale")
    return `<p class="cite-note">The source changed after this answer cited it.</p>`;
  return "";
}

/** The hover card body (option C): the same fields as the design-system citation card. */
function cardHtml(c) {
  const s = c.source;
  return `<div class="hc-head">${badge(c.state)}<span class="mono muted">${c.handle}</span></div>
<blockquote class="excerpt mono">${esc(c.snippet)}</blockquote>
<dl class="facts"><dt>Source</dt><dd class="mono">${esc(s.label)}${esc(c.loc)}</dd><dt>Version</dt><dd class="mono">${s.version ?? "live"}</dd><dt>${s.kind === "live" ? "Read" : "Last updated"}</dt><dd class="mono">${esc(s.updated)}</dd><dt>Freshness</dt><dd class="fresh">${freshHtml(c, false)}</dd></dl>${noteHtml(c)}`;
}

function sentenceHtml(sn, i, t, opt) {
  const chips = sn.cites.map((h) => chip({ ...t.cites[h], handle: h }, opt)).join("");
  const caret = sn.partial ? `<span class="caret" aria-hidden="true"></span>` : "";
  const text = esc(sn.text);
  return `<span data-slot="sentence" data-index="${i + 1}">${text}${caret}${chips} </span>`;
}

function uniqueSources(t) {
  const seen = new Map();
  for (const h of Object.keys(t.cites)) {
    const s = t.cites[h].source;
    if (!seen.has(s.label)) seen.set(s.label, s);
  }
  if (t.foundSources) for (const s of t.foundSources) if (!seen.has(s.label)) seen.set(s.label, s);
  return [...seen.values()];
}

const SHOWN_STATES = ["supported", "unsupported", "checking", "stale", "not-verified"];
function tally(t) {
  const n = {};
  for (const c of Object.values(t.cites)) n[c.state] = (n[c.state] ?? 0) + 1;
  return `<span class="tally">${SHOWN_STATES.filter((s) => n[s])
    .map((s) => `<span class="tally-item" data-state="${s}">${icon(s)}${n[s]} ${LABEL[s]}</span>`)
    .join("")}</span>`;
}

function citeRow(c, streaming) {
  return `<li class="cite-row" data-cite="${c.handle}" data-state="${c.state}">
<button type="button" class="cite-row-btn">${badge(c.state)}<span class="mono">${c.handle}</span><span class="mono muted loc">${esc(c.loc)}</span></button>
<blockquote class="excerpt mono">${esc(c.snippet)}</blockquote>
<p class="fresh">${freshHtml(c, streaming)}</p>${noteHtml(c)}</li>`;
}

function sourceItem(t, s) {
  const cites = Object.entries(t.cites)
    .filter(([, c]) => c.source.label === s.label)
    .map(([h, c]) => citeRow({ ...c, handle: h }, t.streaming));
  const kind = s.kind === "live" ? "live source" : "document";
  const body = cites.length
    ? `<ul class="cite-list">${cites.join("")}</ul>`
    : `<p class="muted found">Found, not cited yet.</p>`;
  return `<li class="source" data-slot="source">
<div class="source-head"><span class="mono path">${esc(s.label)}</span><span class="kind">${kind}</span></div>
<p class="meta muted">${s.kind === "live" ? `Read ${esc(s.updated)}` : `Current ${s.current ?? s.version}, ${esc(s.updated)}`}</p>${body}</li>`;
}

function sourcesLine(t) {
  const searched = t.searched ?? [];
  const lines = [];
  if (searched.length || t.timedOut?.length || t.failed?.length) {
    lines.push(
      `<p data-slot="sources-searched">Sources searched: ${searched.length ? searched.map(esc).join(", ") : "none"}</p>`,
    );
    if (t.timedOut?.length)
      lines.push(
        `<p data-slot="sources-timed-out">Did not respond in time: ${t.timedOut.map(esc).join(", ")}</p>`,
      );
    if (t.failed?.length)
      lines.push(
        `<p data-slot="sources-failed">Could not be reached: ${t.failed.map(esc).join(", ")}</p>`,
      );
  }
  return lines.length
    ? `<div class="sources-line muted" data-slot="sources-line">${lines.join("")}</div>`
    : "";
}

/** The answer-level footer: this is where the three options differ. */
function footer(t, opt, sid) {
  const srcs = uniqueSources(t);
  if (srcs.length === 0) return sourcesLine(t);
  if (opt === "a") {
    const id = `sources-${sid}-${t.id}`;
    const open = t.id === (STATE_TURNS[sid].at(-1)?.id ?? "") ? "true" : "false";
    return `<div class="sources" data-slot="sources">
<button type="button" class="sources-trigger" data-slot="sources-trigger" aria-expanded="${open}" aria-controls="${id}">${icon("chevron", "chev")}<span class="st-label">Sources</span><span class="count">${srcs.length}</span>${tally(t)}</button>
<div class="sources-content" data-slot="sources-content" id="${id}"${open === "true" ? "" : " hidden"}>
<ul class="source-list">${srcs.map((s) => sourceItem(t, s)).join("")}</ul>${sourcesLine(t)}</div></div>`;
  }
  if (opt === "b") {
    return `<div class="evidence-foot"><button type="button" class="evidence-link" data-action="select-turn" aria-pressed="false">${icon("pane")}<span>Evidence: ${srcs.length} sources, ${Object.keys(t.cites).length} citations</span><span class="sel-note">Shown in pane</span></button></div>`;
  }
  const names = srcs.map((s) => esc(s.short)).join(", ");
  return `<div class="sources-summary" data-slot="sources"><span class="ss-label">Sources</span><span class="ss-list">${names}</span>${tally(t)}</div>`;
}

function turnHtml(t, opt, sid) {
  const parts = [];
  const sentences = t.sentences.map((sn, i) => sentenceHtml(sn, i, t, opt)).join("");
  if (sentences || t.streaming)
    parts.push(`<div class="answer" data-slot="sentences">${sentences}</div>`);
  if (t.streaming) {
    parts.push(
      `<p role="status" class="status-line" data-slot="stream-status">${icon("checking", "spin")}<span>Answering: ${t.sentences.length} sentences so far, ${t.foundSources.length} sources found, citations still being checked.</span></p>`,
    );
  }
  if (t.cutOff)
    parts.push(
      `<p role="status" class="note" data-slot="cut-off">This answer was cut off at the length limit. Ask a follow-up to continue.</p>`,
    );
  if (t.retracted)
    parts.push(
      `<p role="status" class="note strong" data-slot="retracted">Retracted: ${t.retracted} sentences were taken back because no citation held up.</p>`,
    );
  if (t.abstain)
    parts.push(
      `<p role="status" class="note abstain" data-slot="abstain"><span class="strong">No answer.</span> ${esc(t.abstain)}</p>`,
    );
  if (t.error)
    parts.push(
      `<p role="alert" class="note err" data-slot="turn-error">${esc(t.error.lead)} ${esc(t.error.message)}</p>`,
    );
  if (t.interrupted)
    parts.push(
      `<p role="alert" class="note err" data-slot="interrupted">The connection ended before the answer finished. Open citations show as not verified.</p>`,
    );
  if (t.abstain) parts.push(sourcesLine(t));
  else parts.push(footer(t, opt, sid));
  const done = !t.streaming && t.sentences.length > 0 ? "Answer finished." : "";
  return `<article class="turn" data-slot="turn" data-turn="${t.id}-${sid}" data-status="${t.status}">
<div class="message" data-slot="message" data-from="user"><h2 class="msg-label">Question ${t.n}</h2><div data-slot="message-content"><p class="q-text">${esc(t.question)}</p></div></div>
<div class="message" data-slot="message" data-from="assistant"><p class="msg-label">Answer</p><div data-slot="message-content">${parts.join("")}</div><p role="status" class="sr-only" data-slot="turn-announce">${done}</p></div>
</article>`;
}

// ---- Pane (option B) ----------------------------------------------------------------------------

function paneTurn(t, sid) {
  const srcs = uniqueSources(t);
  let body;
  if (srcs.length)
    body = `<ul class="source-list">${srcs.map((s) => sourceItem(t, s)).join("")}</ul>${sourcesLine(t)}`;
  else if (t.error)
    body = `<p class="muted">No evidence: the turn failed before any source was read.</p>`;
  else body = `<p class="muted">No source was cited.</p>${sourcesLine(t)}`;
  const q = t.question.length > 52 ? `${t.question.slice(0, 50)}...` : t.question;
  return `<div class="pane-turn" data-turn="${t.id}-${sid}" hidden><p class="pane-sub muted">Answer to question ${t.n}: ${esc(q)}</p>${srcs.length ? tally(t) : ""}${body}</div>`;
}

// ---- Prompt input -------------------------------------------------------------------------------

function prompt(sid, turns) {
  const follow = turns.length > 0;
  const streaming = sid === "streaming";
  const id = `q-${sid}`;
  const submit = streaming
    ? `<button type="button" class="btn" data-slot="prompt-input-submit" aria-label="Stop answering">${icon("stop")}Stop</button>`
    : `<button type="button" class="btn primary" data-slot="prompt-input-submit" disabled>${icon("send")}Ask</button>`;
  const status = streaming ? "Answering..." : "Ctrl+Enter to send";
  return `<form class="prompt" data-slot="prompt-input" onsubmit="return false">
<label for="${id}">${follow ? "Ask a follow-up" : "Ask a question"}</label>
<textarea id="${id}" data-slot="prompt-input-textarea" rows="2" maxlength="2000" placeholder="How do I restart vm-example-01?"></textarea>
<div class="prompt-bar"><span class="prompt-status muted" data-slot="prompt-input-status">${status}</span><span class="grow"></span>${follow ? `<button type="button" class="btn ghost">New conversation</button>` : ""}${submit}</div></form>`;
}

function emptyConv() {
  return `<div class="empty" data-slot="conversation-empty"><h2>Ask a question</h2><p class="muted">Answers cite the sources they draw on. Each citation shows whether it was checked.</p><p class="muted eg">For example: why a guest restarted, how backups are scheduled, which runbook covers a restore.</p></div>`;
}

function heading() {
  return `<div class="page-head"><h1>Ask</h1><p class="muted">Answers cite the sources they draw on. Each citation shows whether it was checked.</p></div>`;
}

function conversation(sid, turns, opt, withHead) {
  const body = turns.length ? turns.map((t) => turnHtml(t, opt, sid)).join("") : emptyConv();
  return `<div class="conversation" data-slot="conversation"><div class="conv-scroll" data-slot="conversation-content" role="region" aria-label="Conversation" tabindex="0"><div class="col">${withHead ? heading() : ""}${body}</div></div><button type="button" class="scroll-btn btn icon" data-slot="conversation-scroll-button" data-action="scroll-bottom" aria-label="Scroll to the latest message" hidden>${icon("down")}</button></div>`;
}

const hoverCard = `<div class="hovercard" data-slot="inline-citation-card" id="hc" role="tooltip" hidden></div>`;

// ---- Per-option layout of one state ------------------------------------------------------------

function panelA(sid) {
  const turns = STATE_TURNS[sid];
  return `<div class="a-wrap">${conversation(sid, turns, "a", true)}<div class="prompt-dock"><div class="col">${prompt(sid, turns)}</div></div></div>`;
}

function panelB(sid) {
  const turns = STATE_TURNS[sid];
  const pane = turns.length
    ? turns.map((t) => paneTurn(t, sid)).join("")
    : `<p class="muted pane-empty">Evidence for an answer appears here. Select a citation to see its source, verdict and freshness.</p>`;
  return `<div class="b-layout" data-drawer="closed">
<div class="b-main"><div class="conv-head"><div class="col head-row">${heading()}<button type="button" class="btn pane-toggle" data-action="toggle-pane" aria-expanded="false" aria-controls="pane-${sid}">${icon("pane")}Evidence</button></div></div>
${conversation(sid, turns, "b", false)}<div class="prompt-dock">${prompt(sid, turns)}</div></div>
<div class="scrim" data-action="close-overlay" hidden></div>
<aside class="pane" id="pane-${sid}" data-slot="evidence-pane" aria-label="Evidence"><div class="pane-head"><h2>Evidence</h2><button type="button" class="btn icon ghost pane-close" data-action="close-overlay" aria-label="Close evidence">${icon("close")}</button></div>${pane}</aside></div>`;
}

function panelC(sid) {
  const turns = STATE_TURNS[sid];
  const current = CURRENT_TITLE[sid];
  const items = [
    `<li><a href="#" class="rail-item" aria-current="page"><span class="ri-title">${esc(current)}</span><span class="ri-meta muted">${sid === "empty" ? "Not started" : `Today, ${turns.length} ${turns.length === 1 ? "turn" : "turns"}`}</span></a></li>`,
    ...HISTORY.map(
      (h) =>
        `<li><a href="#" class="rail-item"><span class="ri-title">${esc(h.title)}</span><span class="ri-meta muted">${h.when}, ${h.turns} ${h.turns === 1 ? "turn" : "turns"}</span></a></li>`,
    ),
  ].join("");
  return `<div class="c-layout" data-rail="closed">
<nav class="rail" id="rail-${sid}" aria-label="Conversations"><div class="rail-head"><h2>Conversations</h2><button type="button" class="btn icon ghost rail-close" data-action="close-overlay" aria-label="Close conversations">${icon("close")}</button></div><button type="button" class="btn rail-new">${icon("plus")}New conversation</button><ul class="rail-list">${items}</ul></nav>
<div class="scrim" data-action="close-overlay" hidden></div>
<div class="c-main"><div class="conv-head"><div class="col head-row"><button type="button" class="btn rail-toggle" data-action="toggle-rail" aria-expanded="false" aria-controls="rail-${sid}">${icon("rail")}Conversations</button>${heading()}</div></div>
${conversation(sid, turns, "c", false)}<div class="prompt-dock"><div class="col">${prompt(sid, turns)}</div></div>${hoverCard}</div></div>`;
}

const PANELS = { a: panelA, b: panelB, c: panelC };

/** All seven states of one option, each in its own panel; CSS shows the one on <html data-state>. */
export function renderPanels(opt) {
  return STATE_KEYS.map(
    (sid) =>
      `<div class="state-panel" data-state="${sid}" data-slot="state-${sid}">${PANELS[opt](sid)}</div>`,
  ).join("\n");
}

export function renderStateButtons() {
  return STATE_KEYS.map(
    (k) =>
      `<button type="button" data-set="state:${k}" aria-pressed="false">${STATE_LABELS[k]}</button>`,
  ).join("");
}

export const shellIcons = {
  sun: icon("sun"),
  moon: icon("moon"),
  menu: icon("menu"),
};
