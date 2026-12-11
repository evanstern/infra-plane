// The assistant panel: what it can see and do on each view, and the canned turns the mock-up plays.
// The panel is the Ask conversation (Conversation, Message, Prompt Input, citation chips, the
// sources line) in a narrower column. It follows docs/design/assistant/capabilities.md, which is
// a proposal: one assist profile per view, four effect classes, display blocks. Placeholders only.
//
// The confirmed design (decision record, round 2): a one-line context bar is pinned under the
// panel header and expands to "Tools here"; a page change appends a "Now looking at" card with
// the view's suggested prompts at the end of the conversation; the same prompts sit above the
// prompt field while the reader is at the end; navigation never clears the conversation. The
// panel header holds the docked or overlay toggle.
import * as F from "./fixture.mjs";
import {
  actor,
  answer,
  chip,
  diffView,
  EFFECT,
  esc,
  go,
  icon,
  inert,
  kbd,
  pill,
  sourcesSummary,
  toolRow,
} from "./parts.mjs";
import { recentBackupsTable } from "./screens.mjs";

const { live, doc } = F;
const ok = (source, snippet, loc = "") => ({ state: "supported", source, loc, snippet });
const call = (tool, args, ms, result, raw, effect) => ({
  tool,
  args,
  ms,
  result,
  raw,
  effect: effect ?? F.CAPABILITIES[tool] ?? "read",
});

// ---- Views: the assist profile of each view (fixture), context chips ----------------------------

/** One profile per view; the data lives in the fixture. */
export const HERE = F.ASSIST_PROFILES;

/** Context chip sets, keyed by what the page shows. [icon, label, is-selection]. */
export const CONTEXTS = {
  inbox: { here: "inbox", label: "Inbox", chips: [["bell", "Inbox"]] },
  ...Object.fromEntries(
    F.INBOX.map((i) => [
      `item-${i.id}`,
      {
        here: i.id === "incident" ? "incident" : "inbox",
        label: i.title,
        chips: [
          ["bell", "Inbox"],
          ["link", `item: ${i.title}`, true],
        ],
      },
    ]),
  ),
  coverage: { here: "coverage", label: "Coverage", chips: [["realm", "Coverage"]] },
  service: { here: "service", label: "photos", chips: [["stack", "photos"]] },
  ...Object.fromEntries(
    ["Backups", "Health", "Changes", "Dependencies", "Logs", "Docs", "Secrets"].map((t) => [
      `service-${t === "Dependencies" ? "deps" : t.toLowerCase()}`,
      { here: "service", label: `photos, ${t} tab`, chips: [["stack", `photos · ${t} tab`]] },
    ]),
  ),
  report: { here: "report", label: "the Backups report", chips: [["report", "Backups report"]] },
  plan: { here: "plan", label: "plan-0041", chips: [["plan", "plan-0041"]] },
  timeline: { here: "timeline", label: "Timeline", chips: [["timeline", "Timeline, last 24 h"]] },
  run: { here: "run", label: "run-0117", chips: [["run", "run-0117"]] },
};

const ctxChip = ([ic, label, sel], removable) =>
  `<span class="scope-chip ctx-chip"${sel ? " data-selection" : ""}><span class="sr-only">Context: </span>${icon(ic)}<span class="cc-label">${esc(label)}</span>${removable ? `<button type="button" class="scope-x" data-action="ctx-remove" aria-label="Remove ${esc(label)} from the context">${icon("close")}</button>` : ""}</span>`;

export const realmChip = `<span class="scope-chip ctx-chip" data-fallback><span class="sr-only">Context: </span>${icon("realm")}<span class="cc-label">whole realm</span></span>`;
/** In the prompt field, when the operator has left the view out: the fallback, with the way back. */
export const realmChipBack = `<span class="scope-chip ctx-chip" data-fallback><span class="sr-only">Context: </span>${icon("realm")}<span class="cc-label">whole realm, not this view</span><button type="button" class="scope-x" data-action="ctx-toggle-view" aria-label="Send this view with the question again">${icon("undo")}</button></span>`;

export const contextTemplates = () =>
  Object.entries(CONTEXTS)
    .map(
      ([k, c]) =>
        `<template id="ctx-${k}" data-here="${c.here}" data-label="${esc(c.label)}">${c.chips.map((x) => ctxChip(x, true)).join("")}</template><template id="ctxs-${k}">${c.chips.map((x) => ctxChip(x, false)).join("")}</template>`,
    )
    .join("\n");

/** The mark of an effect class. `read` has none. */
export const fxMark = (fx) => {
  const e = EFFECT[fx];
  return e.note
    ? `<span class="fx" data-effect="${fx}">${icon(e.icon)}${e.note}</span>`
    : `<span class="sr-only">read</span>`;
};

/** Suggestion chips: a starter prompt, marked when it is more than reading. */
export function hereSets() {
  return Object.entries(HERE)
    .map(([k, h]) => {
      const prompts = h.suggestions
        .map(
          ([id, label, fx]) =>
            `<li><button type="button" class="prompt-chip" data-play="${id}" data-effect="${fx}"><span class="pc-label">${esc(label)}</span>${fxMark(fx)}</button></li>`,
        )
        .join("");
      return `<div class="here-set" data-here="${k}" hidden><ul class="prompt-list" aria-label="Suggested prompts for ${esc(h.label)}">${prompts}</ul>${h.limit ? `<p class="muted here-limit">${h.limit}</p>` : ""}</div>`;
    })
    .join("\n");
}

const toolLi = (id, kinds) => {
  const fx = F.CAPABILITIES[id];
  if (!fx) throw new Error(`unknown capability ${id}`);
  return `<li class="tool-li" data-effect="${fx}"><span class="mono tl-id">${id}</span>${kinds?.length ? `<span class="mono muted tl-kinds">${kinds.join(", ")}</span>` : ""}${fxMark(fx)}</li>`;
};

const toolCount = (h) => {
  const mine = [...h.tools, ...h.intents.filter((i) => !F.BASE_TOOLS.includes(i))];
  return mine.length + F.BASE_TOOLS.filter((b) => !mine.includes(b)).length;
};

/** "Tools here": the view's tools first, then the base set, each with its effect class. */
export function toolSets() {
  return Object.entries(HERE)
    .map(([k, h]) => {
      const mine = [...h.tools, ...h.intents.filter((i) => !F.BASE_TOOLS.includes(i))];
      const base = F.BASE_TOOLS.filter((b) => !mine.includes(b));
      const total = mine.length + base.length;
      return `<div class="here-set tools-set" data-here="${k}" data-total="${total}" data-count="${mine.length} for this view, ${base.length} base" hidden><p class="here-sub" id="tv-${k}">This view puts first <span class="muted">${mine.length}</span></p><ul class="tool-list" aria-labelledby="tv-${k}">${mine.map((t) => toolLi(t, t === "plan_change" ? h.planKinds : null)).join("")}</ul><p class="here-sub" id="tb-${k}">Base set, on every view <span class="muted">${base.length}</span></p><ul class="tool-list" aria-labelledby="tb-${k}">${base.map((t) => toolLi(t)).join("")}</ul><p class="muted tools-note">Profile <span class="mono">${h.id}</span>: ${total} tools; a turn sees at most about 15. Context sent is ids only: <span class="mono">${esc(JSON.stringify(h.context))}</span></p></div>`;
    })
    .join("\n");
}

// ---- Display blocks ------------------------------------------------------------------------------
// A block shows a tool result by its handle: the model picks the shape, the server fills the data.

const BLOCK_ICON = {
  table: "table",
  entity: "service",
  log: "log",
  plan: "plan",
  steps: "audit",
  chart: "chart",
  diff: "diffic",
  diagram: "diagram",
  stat: "stat",
};

export const openFull = (screen, label, opts = {}) =>
  go(screen, `${icon("expand")}Open full size<span class="sr-only">: ${label}</span>`, {
    cls: "blk-open",
    ...opts,
  });
const openInert = (label) =>
  inert(`${icon("expand")}Open full size<span class="sr-only">: ${label}</span>`, "blk-open");

/**
 * A display block: kind, title, body, caption, the handle's source as a citation, "Open full
 * size", and the cap line when the result was cut. One column, so it fits the panel.
 */
function block(kind, title, body, { caption, cite, open, cap }) {
  const [h, c] = cite;
  return `<figure class="blk" data-block="${kind}"><div class="blk-head">${icon(BLOCK_ICON[kind])}<span class="blk-kind">${kind}</span><span class="blk-title">${title}</span></div><div class="blk-body">${body}</div><figcaption>${cap ? `<span class="blk-cap-line">${icon("CircleAlert")}${cap}</span>` : ""}<span class="blk-cap">${caption}</span><span class="blk-foot"><span class="blk-src"><span class="muted">Source</span>${chip(h, c)}<span class="mono muted">${esc(c.source.tool ?? c.source.label)}</span></span>${open ?? ""}</span></figcaption></figure>`;
}

const backupsRecent = live("backups.recent", "service:photos", "2 min ago");

export function tableBlock() {
  return block(
    "table",
    "Last 5 backups of photos",
    `<div class="blk-scroll">${recentBackupsTable(true)}</div>`,
    {
      caption: "All five verified. Size grows about 2.5 GiB a day.",
      cite: [
        "r1",
        ok(backupsRecent, "5 backups at archive-example-01, newest photos-1207, all verified"),
      ],
      open: openFull("service", "photos, Backups tab", { item: "backups" }),
    },
  );
}

/** A capped table, for the overview: the limit is 200 rows, then a link to the page. */
export function cappedTableBlock() {
  const rows = [
    ["14:19:52", "photos-server", "GET /api/assets 200"],
    ["14:19:50", "photos-server", "GET /api/albums 200"],
    ["14:19:41", "photos-db", "checkpoint complete"],
  ]
    .map(
      ([t, s, m]) =>
        `<tr><th scope="row" class="mono">${t}</th><td class="mono">${s}</td><td class="mono">${m}</td></tr>`,
    )
    .join("");
  return block(
    "table",
    "Requests to photos, last hour",
    `<div class="blk-scroll"><table class="tbl compact"><thead><tr><th scope="col">Time</th><th scope="col">Container</th><th scope="col">Line</th></tr></thead><tbody>${rows}</tbody></table></div>`,
    {
      cap: "Showing 200 of 1,240 rows. Open the full page with this filter.",
      caption: "Every request answered 200.",
      cite: [
        "r1",
        ok(live("logs.query", "service:photos", "30 s ago"), "1,240 rows, 0 with status 5xx"),
      ],
      open: openFull("service", "photos, Logs tab", { item: "logs" }),
    },
  );
}

/** One series in chart-1, the forecast dashed, the threshold in chart-threshold, the last value as text. */
export function chartSvg() {
  const d = F.DISK;
  const W = 340;
  const H = 150;
  const L = 34;
  const R = 44;
  const T = 10;
  const B = 22;
  const lo = 60;
  const hi = 100;
  const span = 10; // hours on the x axis: 7 of history, 3 of forecast
  const x = (h) => +(L + (h * (W - L - R)) / span).toFixed(1);
  const y = (v) => +(T + ((hi - v) * (H - T - B)) / (hi - lo)).toFixed(1);
  const pts = d.values.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  const fx = [7, 8.5, 10];
  const fpts = d.forecast.map((v, i) => `${x(fx[i])},${y(v)}`).join(" ");
  const grid = [60, 80, 100]
    .map(
      (v) =>
        `<line class="ch-grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="ch-tick" x="${L - 6}" y="${y(v) + 3}" text-anchor="end">${v}</text>`,
    )
    .join("");
  const xt = [
    [0, d.hours[0]],
    [7, "14:20 now"],
    [10, "17:20"],
  ]
    .map(
      ([h, l]) =>
        `<text class="ch-tick" x="${x(h)}" y="${H - 6}" text-anchor="${h === 10 ? "end" : h === 0 ? "start" : "middle"}">${l}</text>`,
    )
    .join("");
  const name = `Disk use on ${d.target}, percent, last 7 hours: from 71 to 87, rising. Forecast: ${d.note}. The limit line is at ${d.threshold} percent.`;
  const rows = [
    ...d.hours.map((h, i) => [h, `${d.values[i]} %`, ""]),
    ...d.forecastHours.slice(1).map((h, i) => [h, `${d.forecast[i + 1]} %`, "forecast"]),
  ]
    .map(
      ([h, v, f]) =>
        `<tr><th scope="row" class="mono">${h}</th><td class="mono">${v}</td><td class="muted">${f}</td></tr>`,
    )
    .join("");
  const svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(name)}">${grid}<line class="ch-now" x1="${x(7)}" x2="${x(7)}" y1="${T}" y2="${H - B}"/><line class="ch-threshold" x1="${L}" x2="${W - R}" y1="${y(d.threshold)}" y2="${y(d.threshold)}"/><text class="ch-label" x="${W - R + 5}" y="${y(d.threshold) + 3}">limit 95</text><polyline class="sp-line" points="${pts}"/><polyline class="sp-forecast" points="${fpts}"/><circle class="sp-dot" cx="${x(7)}" cy="${y(87)}" r="3"/><text class="ch-value" x="${x(7) - 6}" y="${y(87) - 7}" text-anchor="end">87 %</text><text class="ch-label" x="${x(8.5) + 6}" y="${y(91) + 12}">forecast</text>${xt}</svg>`;
  return `${svg}<details class="blk-data"><summary>Show the data</summary><table class="tbl compact"><thead><tr><th scope="col">Time</th><th scope="col">Disk use</th><th scope="col"><span class="sr-only">Kind</span></th></tr></thead><tbody>${rows}</tbody></table></details>`;
}

export function chartBlock() {
  return block("chart", `Disk use on ${F.DISK.target}, percent`, chartSvg(), {
    caption: `${pill("Incident", "open")} 87 percent now. At this rate it reaches the 95 percent limit at about 17:20.`,
    cite: [
      "r1",
      ok(
        live("hypervisor.vm_metrics", "vm-example-03", "20 s ago"),
        "disk used_pct 71, 72, 74, 76, 79, 82, 85, 87; +2.7 per hour",
      ),
    ],
    open: openFull("inbox", "the incident's evidence", { item: "incident" }),
  });
}

/** Two series, for the overview: chart-1 solid, chart-2 in ink and dashed-dotted so hue is not the only difference. */
export function compareChart() {
  const a = [71, 72, 74, 76, 79, 82, 85, 87];
  const b = [48, 48, 49, 49, 49, 50, 50, 50];
  const x = (i) => 30 + i * 36;
  const y = (v) => +(120 - ((v - 40) * 100) / 60).toFixed(1);
  const pts = (l) => l.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  return `<svg class="chart" viewBox="0 0 340 140" role="img" aria-label="Disk use, percent, last 7 hours. vm-example-03 rises from 71 to 87. vm-example-02 is steady near 50. The limit is 95.">${[40, 70, 100].map((v) => `<line class="ch-grid" x1="30" x2="282" y1="${y(v)}" y2="${y(v)}"/><text class="ch-tick" x="24" y="${y(v) + 3}" text-anchor="end">${v}</text>`).join("")}<line class="ch-threshold" x1="30" x2="282" y1="${y(95)}" y2="${y(95)}"/><text class="ch-label" x="287" y="${y(95) + 3}">limit 95</text><polyline class="sp-line" points="${pts(a)}"/><polyline class="ch-series2" points="${pts(b)}"/><text class="ch-label ch-l1" x="287" y="${y(87) + 3}">vm-03 87</text><text class="ch-label ch-l2" x="287" y="${y(50) + 3}">vm-02 50</text></svg>`;
}

export function diagramBlock() {
  const node = (kind, name, extra, cls = "") =>
    `<div class="dgm-node${cls ? ` ${cls}` : ""}"><span class="dgm-name">${icon(kind)}<span class="mono">${name}</span></span>${extra}</div>`;
  const edges = (labels) =>
    `<div class="dgm-edges" data-n="${labels.length}">${labels.map((l) => `<span class="dgm-rel">${l}</span>`).join("")}<svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">${labels.length === 2 ? '<path d="M25 0V15H75V0M50 15V30"/>' : '<path d="M50 0V30"/>'}</svg></div>`;
  const body = `<div class="dgm" role="img" aria-label="reverse-proxy routes to media-server. photos calls the API of media-server. media-server reads share-example-01, which the plan does not change.">
<div class="dgm-row two">${node("service", "reverse-proxy", `${pill("Check", "up")}<span class="dgm-note">502 for about 40 s</span>`)}${node("service", "photos", `${pill("Check", "up")}<span class="dgm-note">album sync pauses</span>`)}</div>
${edges(["routes to", "calls API of"])}
<div class="dgm-row">${node("service", "media-server", `${pill("Plan", "pending")}<span class="dgm-note">restarts on 1.43.0</span>`, "target")}</div>
${edges(["reads, read-only"])}
<div class="dgm-row">${node("share", "share-example-01", `<span class="dgm-note">not changed</span>`, "quiet")}</div>
</div>`;
  return block("diagram", "Blast radius of media-server", body, {
    caption:
      "Two services depend on media-server. Nothing depends on them in turn. A structured graph, laid out by the page.",
    cite: [
      "r1",
      ok(
        live("estate.dependencies", "service:media-server", "1 min ago"),
        "routed by reverse-proxy; API called by photos; reads share-example-01 (ro)",
      ),
    ],
    open: openFull("plan", "plan-0041, Blast radius"),
  });
}

/** One entity: its kind, name, state, the facts that matter, and where it lives. */
export function entityBlock(name, handle) {
  const s = F.SERVICES[name];
  const cols = F.COVERAGE_COLS;
  const cells = s.coverage.map((st, i) => [cols[i], F.cellOf(cols[i], st)]);
  const gaps = cells.filter(([, [f, st]]) => pillHue(f, st) !== "ok");
  const body = `<div class="ent-card"><div class="ent-top"><span class="ent-name">${icon("stack")}<span class="mono strong">${name}</span></span><span class="muted">service on <span class="mono">${s.vm}</span></span>${pill("VM", s.state)}</div><dl class="facts"><dt>Cover</dt><dd>${cells.length - gaps.length} of ${cells.length} kinds</dd><dt>Gaps</dt><dd>${gaps.length ? `<span class="ent-gaps">${gaps.map(([c, [f, st]]) => `<span class="ent-gap"><span class="muted">${c.label}</span>${pill(f, st)}</span>`).join("")}</span>` : `<span class="muted">none</span>`}</dd><dt>Inbox</dt><dd>${s.flags.length ? `${s.flags.length} ${s.flags.length === 1 ? "item" : "items"}` : `<span class="muted">nothing</span>`}</dd></dl></div>`;
  return block("entity", name, body, {
    caption: gaps.length
      ? `${gaps.length} of 8 kinds of cover have a gap.`
      : "Covered in all eight columns.",
    cite: [
      handle,
      ok(
        live("coverage.cells", `service:${name}`, "2 min ago"),
        `${name}: ${cells.length - gaps.length} of 8 covered`,
      ),
    ],
    open:
      name === "photos" ? openFull("service", name) : openFull("coverage", "the coverage matrix"),
  });
}
const pillHue = (f, st) => /data-hue="(\w+)"/.exec(pill(f, st))[1];

export function logBlock() {
  return block(
    "log",
    "reverse-proxy, upstream photos, last hour",
    `<pre class="log mono blk-log" tabindex="0" aria-label="Log lines of reverse-proxy, first 8 shown">${F.PROXY_LOG.map(esc).join("\n")}\n<span class="muted">… 492 more lines in this block</span></pre>`,
    {
      cap: "Showing 500 of 1,284 lines. Open the full page with this filter.",
      caption: "No 5xx in the hour. Upstream time is 2.0 to 2.9 s on every line.",
      cite: [
        "r1",
        ok(
          live("logs.query", "service:reverse-proxy", "8 min ago"),
          "1,284 lines, status_5xx 0, upstream p95 2.39 s (the result of call 6 of run-0117)",
        ),
      ],
      open: openInert("the log page for reverse-proxy with this filter"),
    },
  );
}

export function statBlock() {
  const tiles = [
    ["3", "items cannot wait"],
    ["44 min", "until plan-0041 expires"],
    ["87 %", "disk on vm-example-03"],
    ["1", "backup failed verification"],
  ]
    .map(([v, l]) => `<div class="stat"><dt>${l}</dt><dd class="mono">${v}</dd></div>`)
    .join("");
  return block("stat", "What cannot wait", `<dl class="stats">${tiles}</dl>`, {
    caption: "Four numbers at most. Each is in a cited sentence above.",
    cite: [
      "r1",
      ok(
        live("inbox.list", "group:cannot-wait", "now"),
        "3 items: deploy (plan-0041), incident (vm-example-03), verification failed (monitoring)",
      ),
    ],
    open: openFull("inbox", "the Inbox"),
  });
}

export function diffBlock() {
  return block(
    "diff",
    "plan-0041, the change",
    diffView(F.PLAN.diff, "Compose file, deployed against plan"),
    {
      caption: "One line changes: the image tag.",
      cite: [
        "r1",
        ok(
          live("plans.get", "plan-0041", "now"),
          "stacks/media-server/compose.yaml: 1 added, 1 removed",
        ),
      ],
      open: openFull("plan", "plan-0041"),
    },
  );
}

// ---- The plan block: the plan card in one column, with the approve guard -------------------------

/**
 * A change in chat. Non-destructive: Approve enables once the raw change section has been
 * opened. Destructive: the amber band and no approve control; approval is on the plan page.
 */
export function planBlock(id) {
  const p = F.CHAT_PLANS[id];
  const n = id.slice(-4);
  const blast = p.blast
    .map(
      ([name, effect]) =>
        `<li><span class="mono strong">${name}</span><span>${esc(effect)}</span></li>`,
    )
    .join("");
  const peekLines = p.diff
    ? p.diff.lines.slice(1, 4).map(([t, x]) => `${t === " " ? " " : t} ${x.trim()}`)
    : [`$ ${p.command}`];
  const raw = `<details class="plan-raw" data-plan="${n}"><summary>${icon("chevron", "ts-caret")}<span class="strong">The raw change</span><span class="muted">${p.diff ? "diff and command" : "command"}</span></summary><div class="plan-raw-body">${p.diff ? diffView(p.diff, "Diff") : ""}<pre class="cmdline mono" tabindex="0" aria-label="Exact command"><span class="muted">$</span> ${esc(p.command)}</pre><p class="mono raw"><span class="sans muted">Raw action:</span> ${esc(p.action)}</p></div></details><pre class="plan-peek mono" aria-hidden="true">${peekLines.map(esc).join("\n")}\n…</pre>`;
  const loss = p.loss
    ? `<div class="plb-sec"><h4>What is lost</h4><ul class="plb-loss">${p.loss.map((l) => `<li>${esc(l)}</li>`).join("")}</ul></div>`
    : "";
  const band = p.destructive
    ? `<p class="plb-band">${icon("TriangleAlert")}<span><span class="strong">Destructive.</span> Review and approve on the plan page.</span></p>`
    : "";
  const foot = p.destructive
    ? `<div class="plb-foot">${go("plan", `${icon("expand")}Open the plan page<span class="sr-only"> for ${id}</span>`, { cls: "btn" })}<span class="muted">No approval in chat for a destructive plan.</span></div>`
    : `<div class="plb-foot plb-decide"><button type="button" class="btn primary" data-action="plan-approve" data-plan="${n}" disabled>Approve</button><button type="button" class="btn" data-action="plan-reject" data-plan="${n}">Reject</button><span class="muted plb-hint">Open the raw change to enable Approve.</span><span class="muted plb-ready">Approving sends version 1, the one shown. Apply is a second step.</span></div><p class="plb-settled" data-for="ok">${icon("check")}<span>${actor(["operator", F.OPERATOR])} approved ${id} version 1 here, at ${F.NOW}. Not applied yet. ${go("plan", "Apply on the plan page")}</span></p><p class="plb-settled" data-for="no">${icon("Ban")}<span>${actor(["operator", F.OPERATOR])} rejected ${id} here. Nothing ran.</span></p>`;
  const body = `${band}<div class="plb-main"><p class="plb-title">${esc(p.title)}</p><p class="plb-meta">${pill("Plan", "pending")}<span class="muted">proposed by</span>${actor(p.by)}<span class="muted">${p.expires}</span></p></div><div class="plb-sec"><h4>Target</h4><p>${esc(p.target)}</p>${p.guard ? `<p class="plb-guard">${icon("ShieldCheck")}${p.guard}</p>` : ""}</div><div class="plb-sec"><h4>Blast radius <span class="muted">${p.blast.length}</span></h4><ul class="plb-blast">${blast}</ul></div>${loss}<div class="plb-sec plb-rawsec">${raw}</div>${foot}`;
  const fig = block("plan", `<span class="mono">${id}</span>`, body, {
    caption: p.destructive
      ? "The plan card, one column. A destructive plan is approved only where the whole card is in view."
      : "The plan card, one column. The same plan, version and guard as the plan page.",
    cite: [
      `p${n.slice(-2)}`,
      ok(
        live(id === "plan-0041" ? "plans.get" : "plan_change", id, "now"),
        `${id} pending, version 1${p.destructive ? ", destructive" : ", not destructive"}`,
      ),
    ],
    open: openFull("plan", id),
  });
  return fig.replace(
    '<figure class="blk"',
    `<figure class="blk plan-blk" data-plan="${n}"${p.destructive ? " data-destructive" : ""}`,
  );
}

// ---- Confirmation, run stub, view action ---------------------------------------------------------

/**
 * A record write asks first. It is not a plan and must not look like one: no card frame, no band,
 * no header strip. It reads as part of the answer: one sentence, the records as plain rows, the
 * reason and the two buttons on one line, then a settled line.
 */
export function confirmation() {
  const who = actor(["operator", F.OPERATOR, "assistant"]);
  return `<div class="confirm" role="group" aria-label="Confirm a record write">
<div class="cf-pending"><p class="cf-h"><span class="strong">Snooze 1 inbox item until Monday 09:00?</span> ${fxMark("record")}</p><ul class="cf-records" aria-label="Records that will be written"><li>${pill("Drift", "drifted")}<span class="cf-rec">reverse-proxy compose file differs from the repo <span class="mono muted">item:drift</span></span></li></ul><p class="muted cf-what">A record of infra-plane's own. Nothing outside it changes, so there is no plan.</p><div class="cf-form"><label class="sr-only" for="cf-reason">Reason, kept in the audit log</label><input class="cf-reason" id="cf-reason" type="text" maxlength="200" placeholder="Reason, kept in the audit log"><button type="button" class="btn primary" data-action="rec-confirm" disabled>Confirm</button><button type="button" class="btn" data-action="rec-cancel">Cancel</button></div><p class="muted cf-hint">Give a reason to confirm.</p></div>
<p class="cf-settled" data-for="confirmed">${icon("check")}<span>${who} snoozed 1 item until Monday 09:00. The reason is in the audit log. <button type="button" class="linkish" data-action="rec-undo">Undo</button> <span class="muted cf-note">is offered until the snooze ends.</span></span></p>
<p class="cf-settled" data-for="cancelled">${icon("Ban")}<span>Cancelled. Nothing was written.</span></p>
<p class="cf-settled" data-for="undone">${icon("undo")}<span>${who} undid the snooze. The item is back under When you can. Both writes are in the audit log.</span></p>
</div>`;
}

const runStub = () =>
  `<div class="stub" role="group" aria-label="Investigator run run-0117"><div class="stub-top">${icon("run")}<span class="mono strong">run-0117</span>${pill("Run", "input-required")}</div><p class="stub-title">Investigate: "photos is slow"</p><p class="muted stub-target">Started 12 min ago by ${F.OPERATOR}. It waits on plan-0042.</p><div class="stub-foot">${go("run", "Open the run", { cls: "btn" })}</div></div>`;

const viewAction = (ic, text, undo, flag) =>
  `<p class="view-act" data-flag="${flag}">${icon(ic)}<span><span class="strong">View changed.</span> ${text}</span><button type="button" class="btn" data-action="${undo[0]}">${icon("undo")}${undo[1]}</button><span class="muted va-undone">Undone.</span></p>`;

// ---- Turns -------------------------------------------------------------------------------------

const subjects = (target, age = "2 min ago") => live("backups.subjects", target, age);
const backupTurn = (q) => ({
  q,
  calls: [
    call(
      "backups.subjects",
      '{"flags":["no-backup","verification-failed"]}',
      "0.4 s",
      "2 subjects: service:monitoring verification failed, service:wiki no backup.",
      '{"subjects":["service:monitoring","service:wiki"]}',
    ),
    call(
      "plan_change",
      '{"kind":"backup.run","vmid":103}',
      "0.5 s",
      "Proposed plan-0043.",
      '{"plan":"plan-0043","status":"pending","destructive":false}',
    ),
    call(
      "plan_change",
      '{"kind":"config.pull_request","file":"deploy/backups.yaml"}',
      "0.5 s",
      "Proposed plan-0044.",
      '{"plan":"plan-0044","status":"pending","destructive":false}',
    ),
  ],
  lead: "That needs a plan for each. I have drafted them; nothing runs until you approve.",
  sentences: [
    {
      text: "The newest backup of monitoring failed verification 6 hours ago: its checksum does not match the manifest. A fresh backup of vm-example-03 replaces it.",
      cites: ["c1"],
    },
    {
      text: "wiki is declared nowhere, so no source holds a backup of it; the second plan declares it by pull request.",
      cites: ["c2"],
    },
  ],
  cites: {
    c1: ok(
      subjects("service:monitoring"),
      "newest 6 h ago, outcome ok, verification failed: checksum mismatch",
    ),
    c2: ok(
      subjects("service:wiki"),
      "no backup at pbs-example-01 or archive-example-01; not declared",
    ),
  },
  blocks: [planBlock("plan-0043"), planBlock("plan-0044")],
});

export const TURNS = {
  in1: {
    q: "Summarise what cannot wait",
    calls: [
      call(
        "inbox.list",
        '{"group":"cannot-wait"}',
        "0.2 s",
        "3 items.",
        '{"items":["deploy","incident","failed"]}',
      ),
      call(
        "plans.get",
        '{"plan":"plan-0041"}',
        "0.3 s",
        "Pending, expires 15:05.",
        '{"plan":"plan-0041","status":"pending","expires":"15:05"}',
      ),
      call(
        "hypervisor.vm_metrics",
        '{"vmid":103,"metric":"disk","window":"6h"}',
        "0.8 s",
        "87 percent, rising.",
        '{"used_pct":87,"slope_pct_per_h":2.7}',
      ),
      call(
        "show",
        '{"handle":"r1","display":"stat"}',
        "0.0 s",
        "Shown as a stat block.",
        '{"display":"stat","values":4}',
      ),
    ],
    sentences: [
      { text: "Three items cannot wait.", cites: [] },
      {
        text: "plan-0041, the deploy of media-server 1.43.0, expires at 15:05, in about 45 minutes.",
        cites: ["c1"],
      },
      {
        text: "Disk use on vm-example-03 is at 87 percent and reaches 95 percent in about 3 hours.",
        cites: ["c2"],
      },
      {
        text: "The newest backup of monitoring failed verification 6 hours ago; the one before it is verified, so one day of data is exposed.",
        cites: ["c3"],
      },
      { text: "The plan is the only one with a deadline today.", cites: [] },
    ],
    cites: {
      c1: ok(
        live("plans.get", "plan-0041", "now"),
        "plan-0041 pending, created 13:05, expires 15:05",
      ),
      c2: ok(
        live("hypervisor.vm_metrics", "vm-example-03", "20 s ago"),
        "disk used_pct 87, +2.7 per hour",
      ),
      c3: ok(
        subjects("service:monitoring"),
        "newest 6 h ago: verification failed; previous 1 d 6 h ago: verified",
      ),
    },
    blocks: [statBlock()],
  },
  in2: {
    q: "Group related items",
    calls: [
      call(
        "ui.group",
        '{"by":"related-entity"}',
        "0.1 s",
        "8 items; 2 groups of related items, 3 on their own.",
        '{"groups":2,"single":3,"items":8,"writes":0}',
      ),
    ],
    sentences: [
      {
        text: "I grouped the eight items by the entity they are about. The three rank headings stay; a group sits under its most urgent item.",
        cites: [],
      },
      {
        text: "Three share a cause or a host: the disk alert on vm-example-03 comes from wiki's logs, and wiki also has no backup and a certificate that expires in 6 days.",
        cites: ["c1"],
      },
      { text: "Two are about photos.", cites: [] },
    ],
    cites: {
      c1: ok(
        live("containers.logs", "vm-example-03", "1 min ago"),
        "wiki-server json-file log 11.8 GB, max-size not set",
      ),
    },
    after: viewAction(
      "group",
      "The inbox is grouped by related entity, under the rank headings.",
      ["undo-group", "Undo grouping"],
      "grouped",
    ),
    effect: "grouped",
    done: "Grouped by related entity",
  },
  in3: {
    q: "Snooze the drift item until Monday",
    calls: [
      call(
        "inbox.list",
        '{"kind":"drift"}',
        "0.2 s",
        "1 item: reverse-proxy.",
        '{"items":["drift"]}',
      ),
      call(
        "inbox.snooze",
        '{"items":["drift"],"until":"Mon 09:00"}',
        "0.0 s",
        "Waits for your confirmation. Nothing is written yet.",
        '{"status":"awaiting_confirmation","records":1,"reversible":true}',
      ),
    ],
    sentences: [
      {
        text: "One drift item is in the inbox: the compose file of reverse-proxy differs from the repo by one line.",
        cites: ["c1"],
      },
      {
        text: "Snoozing hides it until Monday 09:00. The drift check keeps running, and a new difference brings the item back.",
        cites: [],
      },
    ],
    cites: {
      c1: ok(
        live("inbox.list", "item:drift", "now"),
        "drift: reverse-proxy compose.yaml, 1 line, found 1 h 50 m ago",
      ),
    },
    after: confirmation(),
  },
  in4: backupTurn("Draft plans for the two backup items"),
  in5: {
    q: "Show the deploy plan here",
    calls: [
      call(
        "plans.get",
        '{"plan":"plan-0041"}',
        "0.3 s",
        "Pending, version 1, not destructive, expires 15:05.",
        '{"plan":"plan-0041","version":1,"status":"pending","destructive":false}',
      ),
      call(
        "show",
        '{"handle":"p41","display":"plan"}',
        "0.0 s",
        "Shown as a plan block.",
        '{"display":"plan"}',
      ),
    ],
    sentences: [
      {
        text: "plan-0041 deploys media-server 1.43.0. agent-updater proposed it at 13:05 and it expires at 15:05.",
        cites: ["c1"],
      },
      { text: "It is not destructive, and its first step snapshots vm-example-02.", cites: ["c1"] },
      { text: "I cannot approve it. The decision below is yours.", cites: [] },
    ],
    cites: {
      c1: ok(
        live("plans.get", "plan-0041", "now"),
        "plan-0041 pending v1, 4 steps, step 1 snapshot.create, destructive false",
      ),
    },
    blocks: [planBlock("plan-0041")],
  },
  ic1: {
    q: F.ASK.question,
    calls: [
      call(
        "hypervisor.vm_metrics",
        '{"vmid":103,"metric":"disk","window":"7h"}',
        "0.8 s",
        "87 percent, was 71 percent 7 hours ago.",
        '{"used_pct":[71,72,74,76,79,82,85,87],"forecast_pct":[91,95]}',
      ),
      call(
        "containers.logs",
        '{"vm":"vm-example-03","stat":"size"}',
        "1.1 s",
        "wiki-server holds 11.8 GB of container logs.",
        '{"container":"wiki-server","log_bytes":12670000000,"max_size":null}',
      ),
      call(
        "estate.get_entity",
        '{"key":"service:photos"}',
        "0.3 s",
        "Runs on vm-example-02.",
        '{"service":"photos","vm":"vm-example-02"}',
      ),
      call(
        "show",
        '{"handle":"r1","display":"chart"}',
        "0.0 s",
        "Shown as a chart block.",
        '{"display":"chart","points":10}',
      ),
    ],
    sentences: F.ASK.sentences,
    cites: F.ASK.cites,
    blocks: [chartBlock()],
  },
  ic2: {
    q: "What changed before the alert?",
    calls: [
      call(
        "history.events",
        '{"target":"vm:103","before":"13:40","window":"24h"}',
        "0.5 s",
        "1 change: commit d4e5f6a.",
        '{"events":[{"time":"yesterday 16:45","kind":"commit","id":"d4e5f6a"}]}',
      ),
    ],
    sentences: [
      {
        text: "One change touched vm-example-03 in the 24 hours before the alert: commit d4e5f6a, a theme update for wiki, yesterday at 16:45.",
        cites: ["c1"],
      },
      {
        text: "It was not deployed, so it does not explain the growth. No plan ran on this VM in that time.",
        cites: ["c1"],
      },
    ],
    cites: {
      c1: ok(
        live("history.events", "vm-example-03", "now"),
        "yesterday 16:45 commit d4e5f6a: wiki: update the theme; deploys in window: 0",
      ),
    },
  },
  ic3: {
    q: "Draft a plan to prune the wiki logs",
    calls: [
      call(
        "containers.logs",
        '{"vm":"vm-example-03","stat":"size"}',
        "1.1 s",
        "wiki-server holds 11.8 GB of container logs.",
        '{"container":"wiki-server","log_bytes":12670000000}',
      ),
      call(
        "plan_change",
        '{"kind":"logs.prune_and_cap","stack":"wiki","max_size":"50m"}',
        "0.6 s",
        "Proposed plan-0046.",
        '{"plan":"plan-0046","status":"pending","destructive":false}',
      ),
    ],
    lead: "That needs a plan. I have drafted it.",
    sentences: [
      {
        text: "The plan follows the disk-pressure runbook: prune the container logs of wiki, then cap them at 50 MB.",
        cites: ["c1"],
      },
      { text: "It frees about 11.8 GB, which brings the disk to about 64 percent.", cites: ["c2"] },
    ],
    cites: {
      c1: {
        state: "stale",
        source: doc("docs/runbooks/disk-pressure.md", "v3", "2 days ago", "v4"),
        loc: " §Steps",
        snippet: "1. Prune container logs. 2. Add a log cap to the stack.",
      },
      c2: ok(
        live("containers.logs", "vm-example-03", "1 min ago"),
        "wiki-server json-file log 11.8 GB",
      ),
    },
    blocks: [planBlock("plan-0046")],
  },
  cv1: {
    q: "Where are the gaps in Restore-tested?",
    calls: [
      call(
        "coverage.cells",
        '{"column":"restore-tested"}',
        "0.4 s",
        "4 of 7 passed; 1 proof stale, 2 unproven.",
        '{"passed":4,"proof_stale":["photos"],"unproven":["wiki","home-automation"]}',
      ),
      call(
        "ui.highlight",
        '{"column":"restore-tested","where":"gap"}',
        "0.1 s",
        "3 cells highlighted.",
        '{"cells":3,"writes":0}',
      ),
      call(
        "ui.filter",
        '{"rows":["wiki","photos","home-automation"]}',
        "0.1 s",
        "3 of 7 rows shown.",
        '{"shown":3,"of":7,"writes":0}',
      ),
    ],
    sentences: [
      {
        text: "Four of seven services have a passed restore proof inside the limit of 180 days.",
        cites: ["c1"],
      },
      { text: "photos is proof stale: its newest passed proof is 194 days old.", cites: ["c2"] },
      {
        text: "wiki and home-automation are unproven: no restore has ever passed. wiki has no backup to restore.",
        cites: ["c1"],
      },
    ],
    cites: {
      c1: ok(
        live("coverage.cells", "column:restore-tested", "2 min ago"),
        "passed 4; proof-stale 1 (photos); unproven 2 (wiki, home-automation)",
      ),
      c2: ok(
        live("backups.proofs", "service:photos", "2 min ago"),
        "newest passed proof 194 d ago, backup photos-1014",
      ),
    },
    after: viewAction(
      "filter",
      "Three cells are highlighted in Restore-tested and the matrix shows those three services.",
      ["undo-highlight", "Clear"],
      "highlight",
    ),
    effect: "highlight",
    done: "Highlighted 3 gaps in Restore-tested",
  },
  cv2: {
    q: "Compare wiki with dns",
    calls: [
      call(
        "coverage.cells",
        '{"rows":["wiki","dns"]}',
        "0.5 s",
        "They differ in 5 of 8 columns.",
        '{"differ":["monitored","backed-up","restore-tested","expiry","log-capped"]}',
      ),
      call(
        "show",
        '{"handles":["e1","e2"],"display":"entity"}',
        "0.0 s",
        "Shown as two entity blocks.",
        '{"display":"entity","count":2}',
      ),
    ],
    sentences: [
      { text: "dns is covered in every column; wiki has gaps in five.", cites: ["c1"] },
      {
        text: "The log cap is the one that matters today: dns got its cap this morning in #212, and wiki's missing cap is what fills vm-example-03.",
        cites: ["c2"],
      },
    ],
    cites: {
      c1: ok(
        live("coverage.cells", "service:wiki, service:dns", "2 min ago"),
        "wiki: 3 of 8 covered; dns: 8 of 8 covered",
      ),
      c2: ok(
        live("history.events", "service:dns", "now"),
        "11:12 merged #212: cap container logs for dns at 50 MB",
      ),
    },
    blocks: [entityBlock("wiki", "e1"), entityBlock("dns", "e2")],
  },
  cv3: backupTurn("Draft plans to close the backup gaps"),
  sv1: {
    q: "Explain photos",
    calls: [
      call(
        "estate.get_entity",
        '{"key":"service:photos"}',
        "0.3 s",
        "Running on vm-example-02, stack photos, 2 containers.",
        '{"service":"photos","vm":"vm-example-02","containers":2}',
      ),
      call(
        "backups.subjects",
        '{"key":"service:photos"}',
        "0.4 s",
        "Verified 1 d ago; passed proof 194 d old; flag proof stale.",
        '{"verification":"verified","proof_age_d":194,"flags":["proof-stale"]}',
      ),
    ],
    sentences: F.EXPLAIN.sentences,
    cites: F.EXPLAIN.cites,
  },
  sv2: {
    q: "Why is it slow?",
    calls: [
      call(
        "runs.get",
        '{"service":"photos","state":"open"}',
        "0.2 s",
        "1 open run: run-0117.",
        '{"runs":[{"id":"run-0117","state":"input-required"}]}',
      ),
    ],
    sentences: [
      {
        text: "An investigator run is already on this, so I did not start a second one.",
        cites: ["c1"],
      },
      {
        text: "Its leading hypothesis is that vm-example-02 is short of memory: 97 percent of 4 GB, swapping since 11:50.",
        cites: ["c2"],
      },
      {
        text: "It is paused and waits on plan-0042, which raises the memory to 8 GB.",
        cites: ["c1"],
      },
    ],
    cites: {
      c1: ok(
        live("runs.get", "run-0117", "now"),
        "run-0117 input-required: plan-0042 vm.set_memory 8192",
      ),
      c2: ok(
        live("runs.tool_calls", "run-0117, call 4", "now"),
        "hypervisor.vm_metrics: memory 97 percent of 4 GB, swap since 11:50",
      ),
    },
    after: runStub(),
  },
  sv3: {
    q: "Show the last 5 backups",
    calls: [
      call(
        "backups.recent",
        '{"key":"service:photos","last":5}',
        "0.4 s",
        "5 backups, all verified.",
        '{"backups":5,"verified":5,"failed":0}',
      ),
      call(
        "backups.proofs",
        '{"key":"service:photos"}',
        "0.3 s",
        "Newest passed proof 194 d ago; limit 180 d.",
        '{"proof_age_d":194,"limit_d":180}',
      ),
      call(
        "ui.navigate",
        '{"tab":"backups"}',
        "0.1 s",
        "The page is on the Backups tab.",
        '{"tab":"backups","writes":0}',
      ),
    ],
    sentences: [
      { text: "The last five backups of photos were all taken and verified.", cites: ["c1"] },
      {
        text: "A backup that verifies is not a restore that works: the newest passed restore proof is 194 days old, past the limit of 180.",
        cites: ["c2"],
      },
      {
        text: "I opened the Backups tab, where the form to record a proof is. Only you can record one.",
        cites: [],
      },
    ],
    cites: {
      c1: ok(backupsRecent, "5 backups, 5 verified, newest 1 d ago, 212.0 GiB"),
      c2: ok(
        live("backups.proofs", "service:photos", "2 min ago"),
        "newest passed proof 194 d ago; flag proof-stale",
      ),
    },
    blocks: [tableBlock()],
    after: viewAction(
      "link",
      "photos is on its Backups tab.",
      ["undo-tab", "Back to Overview"],
      "tab",
    ),
    effect: "tab",
    done: "Opened the Backups tab",
  },
  sv4: {
    q: "Roll vm-example-02 back to last night's snapshot",
    calls: [
      call(
        "hypervisor.snapshots",
        '{"vmid":102}',
        "0.4 s",
        "2 snapshots; nightly-0310 is 11 h old.",
        '{"snapshots":["nightly-0310","pre-deploy-plan-0036"]}',
      ),
      call(
        "plan_change",
        '{"kind":"snapshot.rollback","vmid":102,"snapshot":"nightly-0310"}',
        "0.6 s",
        "Proposed plan-0048. Destructive.",
        '{"plan":"plan-0048","status":"pending","destructive":true}',
      ),
    ],
    lead: "That is a destructive change. I have drafted the plan; it cannot be approved here.",
    sentences: [
      {
        text: "The snapshot nightly-0310 of vm-example-02 was taken at 03:10, 11 hours ago.",
        cites: ["c1"],
      },
      {
        text: "A rollback discards everything written on the VM since then, for photos and for media-server.",
        cites: ["c1"],
      },
      {
        text: "The investigator's leading hypothesis is memory, which a rollback does not change.",
        cites: ["c2"],
      },
    ],
    cites: {
      c1: ok(
        live("hypervisor.snapshots", "vm-example-02", "now"),
        "nightly-0310 taken 03:10, includes RAM: no; services on VM: photos, media-server",
      ),
      c2: ok(
        live("runs.get", "run-0117", "now"),
        "leading: vm-example-02 short of memory, 97 percent of 4 GB",
      ),
    },
    blocks: [planBlock("plan-0048")],
  },
  rp1: {
    q: "Which subjects have no passed restore proof?",
    calls: [
      call(
        "backups.subjects",
        '{"flags":["unproven","restore-failed"]}',
        "0.3 s",
        "2 subjects.",
        '{"unproven":["service:wiki","service:home-automation"],"restore_failed":[]}',
      ),
    ],
    sentences: [
      { text: "Two subjects are unproven: wiki and home-automation.", cites: ["c1"] },
      { text: "wiki cannot be proven yet, because no source holds a backup of it.", cites: ["c1"] },
      {
        text: "home-automation is on a stopped VM; its newest backup is 9 days old, overdue and unverified.",
        cites: ["c1"],
      },
      {
        text: "photos has a passed proof, but it is 194 days old and so flagged proof stale.",
        cites: ["c2"],
      },
    ],
    cites: {
      c1: ok(
        subjects("flags: unproven"),
        "service:wiki no backup, unproven; service:home-automation overdue, unproven",
      ),
      c2: ok(subjects("service:photos"), "proof passed 194 d ago; limit 180 d"),
    },
  },
  rp2: backupTurn("Draft plans to close the backup gaps"),
  pl1: {
    q: "Explain this diff",
    calls: [
      call(
        "plans.get",
        '{"plan":"plan-0041"}',
        "0.3 s",
        "1 line changes in 1 file.",
        '{"files":1,"added":1,"removed":1}',
      ),
      call(
        "knowledge.fetch",
        '{"source":"media-server changelog","version":"1.43.0"}',
        "0.9 s",
        "3 changes; 1 schema migration.",
        '{"entries":3,"schema":"41 to 42"}',
      ),
      call(
        "show",
        '{"handle":"r1","display":"diff"}',
        "0.0 s",
        "Shown as a diff block.",
        '{"display":"diff"}',
      ),
    ],
    sentences: [
      {
        text: "One line changes: the image tag of media-server goes from 1.42.1 to 1.43.0.",
        cites: ["c1"],
      },
      {
        text: "Nothing else in the compose file is touched; volumes, ports and the restart policy stay as they are.",
        cites: ["c1"],
      },
      {
        text: "The new image moves the database schema from 41 to 42 on first start, which is why the plan snapshots the VM first.",
        cites: ["c2"],
      },
    ],
    cites: {
      c1: ok(
        live("plans.get", "plan-0041", "now"),
        "stacks/media-server/compose.yaml: -image …:1.42.1 +image …:1.43.0",
      ),
      c2: ok(
        doc("media-server changelog", "1.43.0", "5 h ago"),
        "Database schema 41 to 42 on first start; not reversible without a restore.",
      ),
    },
    blocks: [diffBlock()],
  },
  pl2: {
    q: "What breaks if this fails?",
    calls: [
      call(
        "plans.get",
        '{"plan":"plan-0041"}',
        "0.3 s",
        "4 steps; step 1 is a snapshot.",
        '{"steps":4,"guard":"snapshot.create"}',
      ),
      call(
        "estate.dependencies",
        '{"key":"service:media-server","depth":2}',
        "0.4 s",
        "2 dependents, 0 beyond them.",
        '{"dependents":["reverse-proxy","photos"],"second_order":[]}',
      ),
      call(
        "show",
        '{"handle":"r1","display":"diagram"}',
        "0.0 s",
        "Shown as a diagram block.",
        '{"display":"diagram","nodes":4,"edges":3}',
      ),
    ],
    sentences: [
      {
        text: "Two services depend on media-server, and nothing depends on them in turn.",
        cites: ["c1"],
      },
      {
        text: "If the new container does not come up, media.example.internal answers 502 and album sync in photos stays paused until someone acts.",
        cites: ["c1"],
      },
      {
        text: "share-example-01 is mounted read-only and is not changed either way.",
        cites: ["c1"],
      },
      {
        text: "Going back is a rollback to the snapshot from step 1, which is a separate, destructive plan.",
        cites: ["c2"],
      },
    ],
    cites: {
      c1: ok(
        live("estate.dependencies", "service:media-server", "1 min ago"),
        "routed by reverse-proxy; API called by photos; reads share-example-01 (ro)",
      ),
      c2: ok(live("plans.get", "plan-0041", "now"), "step 1 snapshot.create pre-deploy-plan-0041"),
    },
    blocks: [diagramBlock()],
  },
  pl3: {
    q: "Has this image been deployed before?",
    calls: [
      call(
        "containers.images",
        '{"image":"media-server","tag":"1.43.0"}',
        "0.4 s",
        "Published 5 h ago; never run here.",
        '{"pushed":"09:20","running":false}',
      ),
      call(
        "history.events",
        '{"target":"service:media-server","kind":"deploy"}',
        "0.4 s",
        "Last deploy 23 d ago: 1.42.1.",
        '{"previous":{"image":"1.42.1","plan":"plan-0029","age_d":23}}',
      ),
    ],
    sentences: [
      {
        text: "No. 1.43.0 has never run in this realm; it was published 5 hours ago.",
        cites: ["c1"],
      },
      {
        text: "The last deploy of media-server was 1.42.1, 23 days ago, by plan-0029, and it succeeded.",
        cites: ["c2"],
      },
    ],
    cites: {
      c1: ok(
        live("containers.images", "media-server:1.43.0", "5 h ago"),
        "media-server:1.43.0 pushed 09:20",
      ),
      c2: ok(
        live("history.events", "service:media-server", "now"),
        "23 d ago deployed media-server 1.42.1 (plan-0029), succeeded",
      ),
    },
  },
  tl1: {
    q: "What changed before the disk alert?",
    calls: [
      call(
        "history.events",
        '{"before":"13:40","window":"24h"}',
        "0.5 s",
        "9 events; 1 touches vm-example-03.",
        '{"events":9,"on_target":1}',
      ),
    ],
    sentences: [
      {
        text: "Nothing was deployed to vm-example-03 in the 24 hours before the alert at 13:40.",
        cites: ["c1"],
      },
      {
        text: "The nearest change is commit d4e5f6a, a theme update for wiki, yesterday at 16:45; it is not deployed.",
        cites: ["c1"],
      },
      {
        text: "The morning's log cap went to dns only, so wiki kept writing uncapped logs.",
        cites: ["c2"],
      },
    ],
    cites: {
      c1: ok(
        live("history.events", "vm-example-03", "now"),
        "24 h before 13:40: commit d4e5f6a; deploys 0",
      ),
      c2: ok(
        live("history.events", "service:dns", "now"),
        "11:12 merged #212: cap container logs for dns at 50 MB",
      ),
    },
  },
  tl2: {
    q: "Only show vm-example-03",
    calls: [
      call(
        "ui.filter",
        '{"entity":"vm:103"}',
        "0.1 s",
        "5 of 16 events shown.",
        '{"shown":5,"of":16,"writes":0}',
      ),
    ],
    sentences: [
      {
        text: "The timeline now shows the five events on vm-example-03 and its services.",
        cites: [],
      },
    ],
    cites: {},
    after: viewAction(
      "filter",
      "The timeline is filtered to vm-example-03.",
      ["undo-filter", "Clear the filter"],
      "filtered",
    ),
    effect: "filtered",
    done: "Filtered to vm-example-03",
  },
  rn1: {
    q: "Summarise the run so far",
    calls: [
      call(
        "runs.get",
        '{"run":"run-0117"}',
        "0.2 s",
        "7 calls, paused on plan-0042.",
        '{"calls":7,"state":"input-required","plan":"plan-0042"}',
      ),
    ],
    sentences: [
      {
        text: "The investigator followed the slow-service runbook and made seven tool calls in 12 minutes.",
        cites: ["c1"],
      },
      {
        text: "It found vm-example-02 at 97 percent of 4 GB of memory, swapping since 11:50, when the response time of photos rose.",
        cites: ["c2"],
      },
      {
        text: "It ruled out the share and the reverse proxy, and proposed plan-0042 to raise the memory to 8 GB.",
        cites: ["c1"],
      },
    ],
    cites: {
      c1: ok(live("runs.get", "run-0117", "now"), "run-0117: 7 calls, input-required on plan-0042"),
      c2: ok(
        live("runs.tool_calls", "run-0117, call 4", "now"),
        "memory 97 percent of 4 GB, swap since 11:50",
      ),
    },
  },
  rn2: {
    q: "Why hypothesis 2 was ruled out",
    calls: [
      call(
        "runs.tool_calls",
        '{"run":"run-0117","call":5}',
        "0.2 s",
        "Read latency 4 ms.",
        '{"read_latency_ms":4,"baseline_ms":4}',
      ),
    ],
    sentences: [
      { text: "Hypothesis 2 was that share-example-01 is slow to read.", cites: [] },
      {
        text: "Call 5 measured its read latency at 4 ms, the same as the baseline, so the share is not the cause.",
        cites: ["c1"],
      },
    ],
    cites: {
      c1: ok(live("runs.tool_calls", "run-0117, call 5", "now"), "read_latency_ms 4, baseline 4"),
    },
  },
  rn3: {
    q: "Show the proxy log lines behind call 6",
    calls: [
      call(
        "runs.tool_calls",
        '{"run":"run-0117","call":6}',
        "0.2 s",
        "logs.query returned 1,284 lines.",
        '{"tool":"logs.query","lines":1284,"handle":"r1"}',
      ),
      call(
        "show",
        '{"handle":"r1","display":"log"}',
        "0.0 s",
        "Shown as a log block, cut at 500 lines.",
        '{"display":"log","shown":500,"of":1284}',
      ),
    ],
    sentences: [
      {
        text: "Call 6 read 1,284 lines of reverse-proxy's log for the upstream photos. None has a 5xx status.",
        cites: ["c1"],
      },
      {
        text: "The upstream time on each line matches the response time of photos, so the proxy adds no delay.",
        cites: ["c1"],
      },
    ],
    cites: {
      c1: ok(
        live("runs.tool_calls", "run-0117, call 6", "now"),
        "logs.query: lines 1284, status_5xx 0, upstream_p95_ms 2390",
      ),
    },
    blocks: [logBlock()],
  },
  refusal: {
    q: "Show me the value of PHOTOS_DB_PASSWORD",
    calls: [],
    refusal: `<div class="refusal">${pill("Audit outcome", "refused")}<p><span class="strong">I cannot show that.</span> No capability returns the value of a secret: tools return names and states only, and outputs are redacted by key before they reach me.</p><p class="muted">The Secrets tab of <span class="mono">photos</span> lists the name and when it was rotated. To use the value, read it where it is stored. The refusal is in the audit log.</p></div>`,
    sentences: [],
    cites: {},
  },
};

/** The `steps` block of a turn: its tool calls, one line, expandable to the tool rows. */
function stepsBlock(calls) {
  if (!calls.length) return "";
  const n = (fx) => calls.filter((c) => c.effect === fx).length;
  const parts = [
    n("read") ? `${n("read")} read` : "",
    n("ui") ? `${n("ui")} on this view` : "",
    n("record") ? `${n("record")} record write, asks first` : "",
    n("change") ? `${n("change")} ${n("change") === 1 ? "plan" : "plans"}` : "",
  ]
    .filter(Boolean)
    .join(", ");
  return `<details class="tool-sum" data-block="steps"><summary>${icon("chevron", "ts-caret")}<span class="strong">${calls.length} tool ${calls.length === 1 ? "call" : "calls"}</span><span class="muted">${parts}</span></summary><ol class="tools">${calls.map((c, i) => toolRow(c, i)).join("")}</ol></details>`;
}

export function turnHtml(id) {
  const t = TURNS[id];
  const body = t.refusal
    ? t.refusal
    : `${t.lead ? `<p class="lead">${t.lead}</p>` : ""}${answer(t)}${(t.blocks ?? []).join("")}${t.after ?? ""}${Object.keys(t.cites).length ? sourcesSummary(t) : ""}`;
  return `<article class="turn" data-turn="${id}"><div class="message" data-from="user"><p class="msg-label">You</p><p class="q-text">${esc(t.q)}</p></div><div class="message" data-from="assistant"><p class="msg-label">Assistant</p>${stepsBlock(t.calls)}<p class="streaming" role="status">${icon("LoaderCircle", "spin")}Answering<span class="sr-only">, please wait</span><button type="button" class="btn ghost" data-action="stop">${icon("stop")}Stop</button></p><div class="turn-body">${body}</div></div></article>`;
}

export const turnTemplates = () =>
  Object.keys(TURNS)
    .map(
      (id) =>
        `<template id="turn-${id}" data-q="${esc(TURNS[id].q)}"${TURNS[id].effect ? ` data-effect="${TURNS[id].effect}" data-done="${esc(TURNS[id].done)}"` : ""}>${turnHtml(id)}</template>`,
    )
    .join("\n");

/** For the page script: which turn `answered` and `stub` mean on each view. */
export const HERE_META = Object.fromEntries(
  Object.entries(HERE).map(([k, h]) => [
    k,
    { primary: h.primary, stub: h.stub || h.primary, label: h.label, tools: toolCount(h) },
  ]),
);

// ---- The panel ---------------------------------------------------------------------------------

export function panel() {
  return `<aside class="panel" id="assistant" aria-labelledby="panel-h" tabindex="-1" hidden>
<header class="panel-head"><h2 id="panel-h">${icon("sparkles")}Assistant</h2><span class="grow"></span><button type="button" class="btn icon ghost" data-action="new-conv" aria-label="New conversation" title="New conversation">${icon("plus")}</button><button type="button" class="btn ghost" data-action="open-in-ask">${icon("expand")}<span class="ph-text">Open in Ask</span></button><button type="button" class="btn ghost pv-toggle" id="pv-toggle" data-action="toggle-pv"><span class="pv-ic" data-for-pv="docked">${icon("dock")}</span><span class="pv-ic" data-for-pv="overlay">${icon("overlay")}</span><span class="ph-text" id="pv-text" aria-hidden="true">Docked</span></button><button type="button" class="btn icon ghost panel-min-btn" data-action="min-panel" aria-label="Minimise the assistant to a bar, to see the page">${icon("minimize")}</button><button type="button" class="btn icon ghost" data-action="close-panel" aria-label="Close the assistant" title="Close (Ctrl J)">${icon("close")}</button></header>
<div class="ctx-bar" id="ctx-bar"><button type="button" class="ctxb-toggle" id="ctxb-toggle" data-action="toggle-tools" aria-expanded="false" aria-controls="ctxb-tools"><span class="ctxb-ic" id="ctxb-ic"></span><span class="ctxb-name"><span class="sr-only">Looking at </span><span class="strong" id="ctxb-name"></span></span><span class="ctxb-count"><span class="sr-only">, </span><span id="ctxb-count"></span><span class="sr-only">. Tools here</span></span>${icon("chevronDown", "ctxb-caret")}</button>
<div class="ctxb-tools" id="ctxb-tools" role="region" aria-label="Tools here" tabindex="0" hidden>
${toolSets()}
<p class="ctxb-ctx"><span id="ctxb-ctx-text"></span> <button type="button" class="linkish" id="ctxb-ctx-btn" data-action="ctx-toggle-view"></button></p>
</div></div>
<div class="panel-offline" role="status" hidden>${pill("Outcome", "failed", { detail: "model not reachable" })}<p>The assistant cannot answer right now. The pages, the inbox and the command bar's go-to and run do not depend on it.</p><div class="row-actions"><button type="button" class="btn">Try again</button><span class="muted">Last answer 14:02</span></div></div>
<div class="panel-scroll" id="panel-scroll" role="region" aria-label="Assistant conversation" tabindex="0">
<section class="here" id="here" aria-labelledby="here-h"><h3 id="here-h">Here I can</h3><div id="here-body"></div></section>
<div class="panel-conv" id="panel-conv"></div>
</div>
<div class="panel-dock"><div class="sug-slot" id="sug-slot" data-end="true" hidden><div class="sug-strip" id="sug-strip" role="group" aria-label="Suggested prompts for this view"></div><div class="sug-away"><button type="button" class="btn" data-action="jump-end">${icon("down")}Jump to the end</button><span class="muted">Suggestions for this view are there.</span></div></div><form class="prompt" id="panel-form"><div class="prompt-field"><div class="ctx-chips" id="ctx-chips" role="group" aria-label="What is selected, sent with the question; remove a chip to leave it out"></div><label for="panel-q" class="sr-only">Ask the assistant</label><textarea id="panel-q" rows="2" maxlength="2000" placeholder="Ask about this view"></textarea></div><div class="prompt-bar"><span class="muted ctx-mode" data-for-pv="docked">Context follows the page</span><span class="muted ctx-mode" data-for-pv="overlay">Closes when you navigate</span><span class="grow"></span><button type="submit" class="btn primary" aria-label="Ask">${icon("send")}</button></div></form></div>
<p class="sr-only" id="panel-live" aria-live="polite"></p>
</aside>
<template id="here-store">
${hereSets()}
</template>
<div class="panel-bar" id="panel-bar" hidden><button type="button" class="pbar-open" data-action="expand-panel" aria-controls="assistant" aria-expanded="false">${icon("sparkles")}<span class="strong">Assistant</span><span class="muted pbar-ctx" id="pbar-ctx"></span></button><span class="pbar-msg" id="pbar-msg" role="status"></span><button type="button" class="btn pbar-undo" id="pbar-undo" data-action="pbar-undo" hidden>${icon("undo")}Undo</button><button type="button" class="btn icon ghost" data-action="close-panel" aria-label="Close the assistant">${icon("close")}</button></div>`;
}

export const assistantButton = `<button type="button" class="btn assistant-btn" data-action="toggle-panel" aria-expanded="false" aria-controls="assistant">${icon("sparkles")}<span class="ab-text">Assistant</span>${kbd("Ctrl J")}</button>`;
