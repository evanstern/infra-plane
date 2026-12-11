// The assistant panel: what it can see and do on each view, and the canned turns the mock-up plays.
// The panel is the Ask conversation (Conversation, Message, Prompt Input, citation chips, the
// sources line) in a narrower column. Placeholders only.
import * as F from "./fixture.mjs";
import { answer, esc, go, icon, kbd, pill, sourcesSummary, toolRow } from "./parts.mjs";
import { backupRunsTable } from "./screens.mjs";

const live = (label, updated) => ({ label, kind: "live", updated });
const doc = (label, version, updated, current) => ({
  label,
  kind: "document",
  version,
  updated,
  current: current ?? version,
});
const ok = (source, snippet, loc = "") => ({ state: "supported", source, loc, snippet });
const call = (tool, args, ms, result, raw, extra = {}) => ({ tool, args, ms, result, raw, ...extra });

// ---- Views: context chips, suggested prompts, tools --------------------------------------------

/** Tool kinds. A read-only tool has a plain icon; the others say what they do. */
const TOOL_KIND = {
  read: { icon: "eye", note: "" },
  view: { icon: "group", note: "this view" },
  plan: { icon: "pencil", note: "makes a plan" },
  run: { icon: "run", note: "starts a run" },
};
const PROMPT_NOTE = { read: "", view: "changes this view", plan: "makes a plan", run: "starts a run" };

/**
 * What the panel offers on each view. `prompts` are [turn id, label, kind]; `tools` are
 * [name, kind]. `primary` is the turn the token `answered` plays, `stub` the one `stub` plays.
 */
export const HERE = {
  inbox: {
    label: "Inbox",
    primary: "in1",
    stub: "in4",
    prompts: [
      ["in1", "Summarise what cannot wait", "read"],
      ["in2", "Group related items", "view"],
      ["in3", "Snooze updates until Monday", "plan"],
      ["in4", "Draft plans for the two backup items", "plan"],
    ],
    tools: [
      ["inbox.list", "read"],
      ["inbox.group", "view"],
      ["inbox.filter", "view"],
      ["inbox.snooze", "plan"],
      ["plans.propose", "plan"],
    ],
  },
  incident: {
    label: "the incident",
    primary: "ic1",
    stub: "ic3",
    prompts: [
      ["ic1", "Why is vm-example-03 short on disk?", "read"],
      ["ic2", "What changed before the alert?", "read"],
      ["ic3", "Draft a plan to prune the wiki logs", "plan"],
    ],
    tools: [
      ["metrics.query", "read"],
      ["logs.search", "read"],
      ["timeline.query", "read"],
      ["plans.propose", "plan"],
    ],
  },
  coverage: {
    label: "Coverage",
    primary: "cv1",
    stub: "cv3",
    prompts: [
      ["cv1", "Where are the gaps in Restore-tested?", "read"],
      ["cv2", "Compare wiki with dns", "read"],
      ["cv3", "Draft plans to close the backup gaps", "plan"],
    ],
    tools: [
      ["coverage.query", "read"],
      ["inventory.compare", "read"],
      ["matrix.filter", "view"],
      ["plans.propose", "plan"],
    ],
  },
  service: {
    label: "photos",
    primary: "sv3",
    stub: "sv4",
    prompts: [
      ["sv1", "Explain photos", "read"],
      ["sv2", "Why is it slow?", "run"],
      ["sv3", "Show the last 5 backups", "read"],
      ["sv4", "Schedule a restore test", "plan"],
    ],
    tools: [
      ["inventory.get_service", "read"],
      ["backups.list", "read"],
      ["checks.query", "read"],
      ["logs.search", "read"],
      ["runs.start", "run"],
      ["plans.propose", "plan"],
    ],
  },
  report: {
    label: "the Backups report",
    primary: "rp1",
    stub: "rp2",
    prompts: [
      ["rp1", "Which services have no restore proof?", "read"],
      ["rp2", "Draft plans to close the backup gaps", "plan"],
    ],
    tools: [
      ["backups.list", "read"],
      ["backups.proofs", "read"],
      ["report.sort", "view"],
      ["plans.propose", "plan"],
    ],
  },
  plan: {
    label: "plan-0041",
    primary: "pl2",
    stub: "",
    prompts: [
      ["pl1", "Explain this diff", "read"],
      ["pl2", "What breaks if this fails?", "read"],
      ["pl3", "Has this image been deployed before?", "read"],
    ],
    tools: [
      ["plans.get", "read"],
      ["graph.dependents", "read"],
      ["deploys.history", "read"],
      ["changelog.read", "read"],
    ],
    limit: "On a plan the assistant reads only. It cannot change, approve or apply the plan.",
  },
  timeline: {
    label: "Timeline",
    primary: "tl1",
    stub: "",
    prompts: [
      ["tl1", "What changed before the disk alert?", "read"],
      ["tl2", "Only show vm-example-03", "view"],
    ],
    tools: [
      ["timeline.query", "read"],
      ["logs.search", "read"],
      ["timeline.filter", "view"],
    ],
  },
  run: {
    label: "run-0117",
    primary: "rn1",
    stub: "",
    prompts: [
      ["rn1", "Summarise the run so far", "read"],
      ["rn2", "Why hypothesis 2 was ruled out", "read"],
    ],
    tools: [
      ["runs.get", "read"],
      ["runs.tool_calls", "read"],
    ],
    limit: "The assistant reads the run. Replying to the agent stays on the run page.",
  },
};

/** Context chip sets, keyed by what the page shows. [icon, label, is-selection]. */
const item = (id) => F.INBOX.find((i) => i.id === id);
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

/** Which context a turn began in (for "Now looking at" and for the Ask screen). */
export const TURN_CTX = {
  in: "inbox",
  ic: "item-incident",
  cv: "coverage",
  sv: "service",
  rp: "report",
  pl: "plan",
  tl: "timeline",
  rn: "run",
};

const ctxChip = ([ic, label, sel], removable) =>
  `<span class="scope-chip ctx-chip"${sel ? " data-selection" : ""}><span class="sr-only">Context: </span>${icon(ic)}<span class="cc-label">${esc(label)}</span>${removable ? `<button type="button" class="scope-x" data-action="ctx-remove" aria-label="Remove ${esc(label)} from the context">${icon("close")}</button>` : ""}</span>`;

export const realmChip = `<span class="scope-chip ctx-chip" data-fallback><span class="sr-only">Context: </span>${icon("realm")}<span class="cc-label">whole realm</span></span>`;

export const contextTemplates = () =>
  Object.entries(CONTEXTS)
    .map(
      ([k, c]) =>
        `<template id="ctx-${k}" data-here="${c.here}" data-label="${esc(c.label)}">${c.chips.map((x) => ctxChip(x, true)).join("")}</template><template id="ctxs-${k}">${c.chips.map((x) => ctxChip(x, false)).join("")}</template>`,
    )
    .join("\n");

export function hereSets() {
  return Object.entries(HERE)
    .map(([k, h]) => {
      const prompts = h.prompts
        .map(
          ([id, label, kind]) =>
            `<li><button type="button" class="prompt-chip" data-play="${id}" data-kind="${kind}"><span class="pc-label">${esc(label)}</span>${PROMPT_NOTE[kind] ? `<span class="pc-note">${icon(TOOL_KIND[kind].icon)}${PROMPT_NOTE[kind]}</span>` : ""}</button></li>`,
        )
        .join("");
      const tools = h.tools
        .map(([name, kind]) => {
          const t = TOOL_KIND[kind];
          return `<li class="tool-chip" data-kind="${kind}">${icon(t.icon)}<span class="mono">${name}</span>${t.note ? `<span class="tc-note">${t.note}</span>` : `<span class="sr-only">read-only</span>`}</li>`;
        })
        .join("");
      return `<div class="here-set" data-here="${k}" hidden><ul class="prompt-list" aria-label="Suggested prompts for ${esc(h.label)}">${prompts}</ul><p class="here-sub" id="tools-${k}">Tools on this view</p><ul class="tool-list" aria-labelledby="tools-${k}">${tools}</ul>${h.limit ? `<p class="muted here-limit">${h.limit}</p>` : ""}</div>`;
    })
    .join("\n");
}

// ---- Rich answer blocks ------------------------------------------------------------------------

const srcChip = (label) => `<span class="blk-src"><span class="muted">Source</span> <span class="mono">${esc(label)}</span></span>`;

/** A rich block: a typed figure with a caption, its source, and a link to the page with the data. */
function block(kind, title, body, { caption, source, open }) {
  const ic = { table: "table", chart: "chart", diagram: "diagram" }[kind];
  return `<figure class="blk" data-block="${kind}"><div class="blk-head">${icon(ic)}<span class="blk-kind">${kind}</span><span class="blk-title">${title}</span></div><div class="blk-body">${body}</div><figcaption><span class="blk-cap">${caption}</span><span class="blk-foot">${srcChip(source)}${open ?? ""}</span></figcaption></figure>`;
}

const openIn = (screen, label, opts = {}) =>
  go(screen, `${icon("link")}Open in page<span class="sr-only">: ${label}</span>`, { cls: "blk-open", ...opts });

export function tableBlock() {
  return block("table", "Last 5 backups of photos", `<div class="blk-scroll">${backupRunsTable()}</div>`, {
    caption: "All five verified. Size grows about 2.5 GB a day.",
    source: "backup repository, 2 min ago",
    open: openIn("service", "photos, Backups tab", { item: "backups" }),
  });
}

/** One series in the accent, the forecast dashed, the threshold in neutral, the last value as text. */
export function chartBlock() {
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
    .map(([h, l]) => `<text class="ch-tick" x="${x(h)}" y="${H - 6}" text-anchor="${h === 10 ? "end" : h === 0 ? "start" : "middle"}">${l}</text>`)
    .join("");
  const name = `Disk use on ${d.target}, percent, last 7 hours: from 71 to 87, rising. Forecast: ${d.note}. The limit line is at ${d.threshold} percent.`;
  const rows = [...d.hours.map((h, i) => [h, `${d.values[i]} %`, ""]), ...d.forecastHours.slice(1).map((h, i) => [h, `${d.forecast[i + 1]} %`, "forecast"])]
    .map(([h, v, f]) => `<tr><th scope="row" class="mono">${h}</th><td class="mono">${v}</td><td class="muted">${f}</td></tr>`)
    .join("");
  const svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(name)}">${grid}<line class="ch-now" x1="${x(7)}" x2="${x(7)}" y1="${T}" y2="${H - B}"/><line class="ch-threshold" x1="${L}" x2="${W - R}" y1="${y(d.threshold)}" y2="${y(d.threshold)}"/><text class="ch-label" x="${W - R + 5}" y="${y(d.threshold) + 3}">limit 95</text><polyline class="sp-line" points="${pts}"/><polyline class="sp-forecast" points="${fpts}"/><circle class="sp-dot" cx="${x(7)}" cy="${y(87)}" r="3"/><text class="ch-value" x="${x(7) - 6}" y="${y(87) - 7}" text-anchor="end">87 %</text><text class="ch-label" x="${x(8.5) + 6}" y="${y(91) + 12}">forecast</text>${xt}</svg>`;
  return block(
    "chart",
    `Disk use on ${d.target}, percent`,
    `${svg}<details class="blk-data"><summary>Show the data</summary><table class="tbl compact"><thead><tr><th scope="col">Time</th><th scope="col">Disk use</th><th scope="col"><span class="sr-only">Kind</span></th></tr></thead><tbody>${rows}</tbody></table></details>`,
    {
      caption: `${pill("Incident", "open")} 87 percent now. At this rate it reaches the 95 percent limit at about 17:20.`,
      source: "metrics: vm-example-03, 20 s ago",
      open: openIn("inbox", "the incident's evidence", { item: "incident" }),
    },
  );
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
    caption: "Two services depend on media-server. Nothing depends on them in turn.",
    source: "inventory graph, 1 min ago",
    open: openIn("plan", "plan-0041, Blast radius"),
  });
}

function compareBlock() {
  const cols = F.COVERAGE_COLS;
  const rows = cols
    .map(
      (c, i) =>
        `<tr><th scope="row">${c.label}</th><td>${pill(c.family, F.SERVICES.wiki.coverage[i])}</td><td>${pill(c.family, F.SERVICES.dns.coverage[i])}</td></tr>`,
    )
    .join("");
  return block(
    "table",
    "wiki against dns",
    `<div class="blk-scroll"><table class="tbl compact"><thead><tr><th scope="col">Cover</th><th scope="col" class="mono">wiki</th><th scope="col" class="mono">dns</th></tr></thead><tbody>${rows}</tbody></table></div>`,
    {
      caption: "dns is covered in all eight columns. wiki has gaps in five.",
      source: "coverage, 2 min ago",
      open: openIn("coverage", "the coverage matrix"),
    },
  );
}

// ---- Stubs and view actions --------------------------------------------------------------------

/** A proposed change in the conversation: a stub of the plan card. Approval is on the plan page. */
export const planStub = (id, title, target) =>
  `<div class="stub" role="group" aria-label="Proposed plan ${id}"><div class="stub-top">${icon("plan")}<span class="mono strong">${id}</span>${pill("Plan", "pending")}</div><p class="stub-title">${esc(title)}</p><p class="muted stub-target">Target: ${target}</p><div class="stub-foot">${go("plan", `Review plan<span class="sr-only"> ${id}</span>`, { cls: "btn" })}<span class="muted">Nothing runs until you approve it there.</span></div></div>`;

const runStub = () =>
  `<div class="stub" role="group" aria-label="Investigator run run-0117"><div class="stub-top">${icon("run")}<span class="mono strong">run-0117</span>${pill("Run", "input-required")}</div><p class="stub-title">Investigate: "photos is slow"</p><p class="muted stub-target">Started 12 min ago by ${F.OPERATOR}. It waits on plan-0042.</p><div class="stub-foot">${go("run", "Open the run", { cls: "btn" })}</div></div>`;

const viewAction = (ic, text, undo, flag) =>
  `<p class="view-act" data-flag="${flag}">${icon(ic)}<span><span class="strong">View changed.</span> ${text}</span><button type="button" class="btn" data-action="${undo[0]}">${icon("undo")}${undo[1]}</button><span class="muted va-undone">Undone.</span></p>`;

const STUBS = {
  retry: planStub("plan-0043", "Retry the backup of monitoring", "monitoring on vm-example-03 · not destructive"),
  add: planStub("plan-0044", "Add volume wiki-db to the nightly backup job", "backup job nightly · not destructive"),
  restore: planStub("plan-0045", "Restore test of photos into a scratch VM", "photos on vm-example-02 · not destructive"),
  prune: planStub("plan-0046", "Prune the container logs of wiki and cap them at 50 MB", "wiki on vm-example-03 · not destructive"),
  snooze: planStub("plan-0047", "Snooze update notices until Monday 09:00", "inbox rule: Update available · reason required, audited"),
};

// ---- Turns -------------------------------------------------------------------------------------

const backupRepo = live("backup repository", "2 min ago");
const backupTurn = (q) => ({
  q,
  calls: [
    call("backups.list", '{"state":["failed","missing"]}', "0.4 s", "2 services: monitoring failed, wiki missing.", '{"failed":["monitoring"],"missing":["wiki"]}'),
    call("plans.propose", '{"action":"backup.retry","service":"monitoring"}', "0.5 s", "Proposed plan-0043.", '{"plan":"plan-0043","status":"pending","destructive":false}', { write: true }),
    call("plans.propose", '{"action":"backup.add_volume","volume":"wiki-db"}', "0.5 s", "Proposed plan-0044.", '{"plan":"plan-0044","status":"pending","destructive":false}', { write: true }),
  ],
  lead: "That needs a plan for each. I have drafted them.",
  sentences: [
    { text: "The backup of monitoring failed 6 hours ago because another run held the repository lock; a retry is enough.", cites: ["c1"] },
    { text: "The volume wiki-db is in no backup job, so the second plan adds it to the nightly job.", cites: ["c2"] },
  ],
  cites: {
    c1: ok(backupRepo, "monitoring 08:20 failed: repository lock held by run 4411"),
    c2: ok(backupRepo, "jobs including volume wiki-db: 0"),
  },
  sources: ["backup repository"],
  after: STUBS.retry + STUBS.add,
});

export const TURNS = {
  in1: {
    q: "Summarise what cannot wait",
    calls: [
      call("inbox.list", '{"group":"cannot-wait"}', "0.2 s", "3 items.", '{"items":["deploy","incident","failed"]}'),
      call("plans.get", '{"plan":"plan-0041"}', "0.3 s", "Pending, expires 15:05.", '{"plan":"plan-0041","status":"pending","expires":"15:05"}'),
      call("metrics.query", '{"vm":"vm-example-03","metric":"disk","window":"6h"}', "0.8 s", "87 percent, rising.", '{"used_pct":87,"slope_pct_per_h":2.7}'),
    ],
    sentences: [
      { text: "Three items cannot wait.", cites: [] },
      { text: "plan-0041, the deploy of media-server 1.43.0, expires at 15:05, in about 45 minutes.", cites: ["c1"] },
      { text: "Disk use on vm-example-03 is at 87 percent and reaches 95 percent in about 3 hours.", cites: ["c2"] },
      { text: "The backup of monitoring failed 6 hours ago; the run before it was verified, so one day of data is exposed.", cites: ["c3"] },
      { text: "The plan is the only one with a deadline today.", cites: [] },
    ],
    cites: {
      c1: ok(live("plans: plan-0041", "now"), "plan-0041 pending, created 13:05, expires 15:05"),
      c2: ok(live("metrics: vm-example-03", "20 s ago"), 'disk_used_pct{vm="vm-example-03"} 87, +2.7 per hour'),
      c3: ok(backupRepo, "monitoring: 08:20 failed (lock held); previous run verified 1 d 6 h ago"),
    },
    sources: ["plans", "metrics: vm-example-03", "backup repository"],
  },
  in2: {
    q: "Group related items",
    calls: [
      call("inbox.group", '{"by":"related-entity"}', "0.3 s", "8 items in 5 groups.", '{"groups":5,"items":8,"reversible":true}', { view: true }),
    ],
    sentences: [
      { text: "I grouped the eight items by the entity they are about: five groups.", cites: [] },
      { text: "Three of them share a cause or a host: the disk alert on vm-example-03 comes from wiki's logs, and wiki also lacks a backup and has a certificate that expires in 6 days.", cites: ["c1"] },
      { text: "Two are about photos.", cites: [] },
    ],
    cites: {
      c1: ok(live("docker: vm-example-03", "1 min ago"), "wiki-server json-file log 11.8 GB, max-size not set"),
    },
    sources: ["docker: vm-example-03"],
    after: viewAction("group", "The inbox is grouped by related entity. Ranking inside a group is unchanged.", ["undo-group", "Undo grouping"], "grouped"),
    effect: "grouped",
  },
  in3: {
    q: "Snooze updates until Monday",
    calls: [
      call("inbox.list", '{"kind":"update"}', "0.2 s", "No update item. 1 update is evidence of plan-0041.", '{"items":[],"attached":[{"update":"media-server 1.43.0","plan":"plan-0041"}]}'),
      call("inbox.snooze", '{"kind":"update","until":"Mon 09:00"}', "0.4 s", "Proposed plan-0047.", '{"plan":"plan-0047","status":"pending","needs_reason":true}', { write: true }),
    ],
    lead: "That needs a plan. I have drafted it.",
    sentences: [
      { text: "No update is in the inbox on its own: the one update, media-server 1.43.0, is part of plan-0041.", cites: ["c1"] },
      { text: "The snooze hides new update notices until Monday 09:00. It does not touch plan-0041, which still expires at 15:05.", cites: [] },
    ],
    cites: { c1: ok(live("plans: plan-0041", "now"), "plan-0041 evidence: image media-server 1.43.0 published 5 h ago") },
    sources: ["plans"],
    after: STUBS.snooze,
  },
  in4: backupTurn("Draft plans for the two backup items"),
  ic1: {
    q: F.ASK.question,
    calls: [
      call("metrics.query", '{"vm":"vm-example-03","metric":"disk","window":"7h"}', "0.8 s", "87 percent, was 71 percent 7 hours ago.", '{"used_pct":[71,72,74,76,79,82,85,87],"forecast_pct":[91,95]}'),
      call("logs.search", '{"vm":"vm-example-03","query":"log size"}', "1.1 s", "wiki-server holds 11.8 GB of container logs.", '{"container":"wiki-server","log_bytes":12670000000,"max_size":null}'),
      call("inventory.get_service", '{"service":"photos"}', "0.3 s", "Runs on vm-example-02.", '{"service":"photos","vm":"vm-example-02"}'),
    ],
    sentences: F.ASK.sentences,
    cites: F.ASK.cites,
    sources: F.ASK.sources,
    block: chartBlock(),
  },
  ic2: {
    q: "What changed before the alert?",
    calls: [
      call("timeline.query", '{"target":"vm-example-03","before":"13:40","window":"24h"}', "0.5 s", "1 change: commit d4e5f6a.", '{"events":[{"time":"yesterday 16:45","kind":"commit","id":"d4e5f6a"}]}'),
    ],
    sentences: [
      { text: "One change touched vm-example-03 in the 24 hours before the alert: commit d4e5f6a, a theme update for wiki, yesterday at 16:45.", cites: ["c1"] },
      { text: "It was not deployed, so it does not explain the growth. No plan ran on this VM in that time.", cites: ["c2"] },
    ],
    cites: {
      c1: ok(live("timeline", "now"), "yesterday 16:45 commit d4e5f6a: wiki: update the theme"),
      c2: ok(live("timeline", "now"), "deploys on vm-example-03, last 24 h: 0"),
    },
    sources: ["timeline"],
  },
  ic3: {
    q: "Draft a plan to prune the wiki logs",
    calls: [
      call("logs.search", '{"vm":"vm-example-03","query":"log size"}', "1.1 s", "wiki-server holds 11.8 GB of container logs.", '{"container":"wiki-server","log_bytes":12670000000}'),
      call("plans.propose", '{"action":"logs.prune_and_cap","service":"wiki","max_size":"50m"}', "0.6 s", "Proposed plan-0046.", '{"plan":"plan-0046","status":"pending","destructive":false}', { write: true }),
    ],
    lead: "That needs a plan. I have drafted it.",
    sentences: [
      { text: "The plan follows the disk-pressure runbook: prune the container logs of wiki, then cap them at 50 MB.", cites: ["c1"] },
      { text: "It frees about 11.8 GB, which brings the disk to about 64 percent.", cites: ["c2"] },
    ],
    cites: {
      c1: { state: "stale", source: doc("docs/runbooks/disk-pressure.md", "v3", "2 days ago", "v4"), loc: " §Steps", snippet: "1. Prune container logs. 2. Add a log cap to the stack." },
      c2: ok(live("docker: vm-example-03", "1 min ago"), "wiki-server json-file log 11.8 GB"),
    },
    sources: ["disk-pressure.md", "docker: vm-example-03"],
    after: STUBS.prune,
  },
  cv1: {
    q: "Where are the gaps in Restore-tested?",
    calls: [
      call("coverage.query", '{"column":"restore-tested"}', "0.4 s", "3 of 7 fresh; 1 overdue, 1 due, 2 with no proof.", '{"fresh":3,"due":1,"overdue":1,"none":2}'),
    ],
    sentences: [
      { text: "Three of seven services have a fresh restore proof.", cites: ["c1"] },
      { text: "photos is overdue: its last restore test was 94 days ago and the limit is 90.", cites: ["c2"] },
      { text: "monitoring is due at 82 days.", cites: ["c2"] },
      { text: "wiki and home-automation have never had a restore test; wiki has no backup to test.", cites: ["c2"] },
    ],
    cites: {
      c1: ok(live("coverage", "2 min ago"), "restore-tested: fresh 3, due 1, overdue 1, none 2"),
      c2: ok(backupRepo, "restore tests: photos 94 d, monitoring 82 d, wiki none, home-automation none"),
    },
    sources: ["coverage", "backup repository"],
  },
  cv2: {
    q: "Compare wiki with dns",
    calls: [
      call("inventory.compare", '{"a":"wiki","b":"dns"}', "0.5 s", "They differ in 5 of 8 columns.", '{"differ":["monitored","backed-up","restore-tested","expiry","log-capped"]}'),
    ],
    sentences: [
      { text: "dns is covered in every column; wiki has gaps in five.", cites: ["c1"] },
      { text: "The log cap is the one that matters today: dns got its cap this morning in #212, and wiki's missing cap is what fills vm-example-03.", cites: ["c2"] },
    ],
    cites: {
      c1: ok(live("coverage", "2 min ago"), "wiki: 3 of 8 covered; dns: 8 of 8 covered"),
      c2: ok(live("timeline", "now"), "11:12 merged #212: cap container logs for dns at 50 MB"),
    },
    sources: ["coverage", "timeline"],
    block: compareBlock(),
  },
  cv3: backupTurn("Draft plans to close the backup gaps"),
  sv1: {
    q: "Explain photos",
    calls: [
      call("inventory.get_service", '{"service":"photos"}', "0.3 s", "Running on vm-example-02, stack photos, 2 containers.", '{"service":"photos","vm":"vm-example-02","containers":2}'),
      call("backups.list", '{"service":"photos","last":1}', "0.4 s", "Verified 1 d ago; restore proof 94 d old.", '{"state":"verified","proof_age_d":94}'),
    ],
    sentences: F.EXPLAIN.sentences,
    cites: F.EXPLAIN.cites,
    sources: F.EXPLAIN.sources,
  },
  sv2: {
    q: "Why is it slow?",
    calls: [
      call("runs.list", '{"service":"photos","state":"open"}', "0.2 s", "1 open run: run-0117.", '{"runs":[{"id":"run-0117","state":"input-required"}]}'),
    ],
    sentences: [
      { text: "An investigator run is already on this, so I did not start a second one.", cites: ["c1"] },
      { text: "Its leading hypothesis is that vm-example-02 is short of memory: 97 percent of 4 GB, swapping since 11:50.", cites: ["c2"] },
      { text: "It is paused and waits on plan-0042, which raises the memory to 8 GB.", cites: ["c1"] },
    ],
    cites: {
      c1: ok(live("agent runs: run-0117", "now"), "run-0117 input-required: plan-0042 vm.set_memory 8192"),
      c2: ok(live("agent runs: run-0117", "now"), "call 4 metrics.query: memory 97 percent of 4 GB, swap since 11:50"),
    },
    sources: ["run-0117"],
    after: runStub(),
  },
  sv3: {
    q: "Show the last 5 backups",
    calls: [
      call("backups.list", '{"service":"photos","last":5}', "0.4 s", "5 runs, all verified.", '{"runs":5,"verified":5,"failed":0}'),
      call("backups.proofs", '{"service":"photos"}', "0.3 s", "Last restore test 94 d ago; limit 90 d.", '{"proof_age_d":94,"limit_d":90}'),
    ],
    sentences: [
      { text: "The last five backups of photos all ran and were verified.", cites: ["c1"] },
      { text: "A backup that verifies is not a restore that works: the last restore test was 94 days ago, past the limit of 90.", cites: ["c2"] },
    ],
    cites: {
      c1: ok(backupRepo, "photos: 5 snapshots, 5 verified, newest 1 d ago, 212 GB"),
      c2: ok(backupRepo, "photos: last restore test 94 d ago"),
    },
    sources: ["backup repository"],
    block: tableBlock(),
  },
  sv4: {
    q: "Schedule a restore test",
    calls: [
      call("backups.proofs", '{"service":"photos"}', "0.3 s", "Last restore test 94 d ago; limit 90 d.", '{"proof_age_d":94,"limit_d":90}'),
      call("plans.propose", '{"action":"backup.restore_test","service":"photos"}', "0.6 s", "Proposed plan-0045.", '{"plan":"plan-0045","status":"pending","destructive":false}', { write: true }),
    ],
    lead: "That needs a plan. I have drafted it.",
    sentences: [
      { text: "The plan restores the newest snapshot of photos into a scratch VM, checks it, and deletes the scratch VM.", cites: ["c1"] },
      { text: "It follows the restore runbook, which has not changed since the last test 94 days ago.", cites: ["c1"] },
    ],
    cites: { c1: ok(doc("docs/runbooks/restore-photos.md", "v3", "94 days ago"), "Restore the newest snapshot into a scratch VM. Compare the asset count.", " §Test") },
    sources: ["restore-photos.md"],
    after: STUBS.restore,
  },
  rp1: {
    q: "Which services have no restore proof?",
    calls: [
      call("backups.proofs", '{"state":"none"}', "0.3 s", "2 services.", '{"none":["wiki","home-automation"]}'),
    ],
    sentences: [
      { text: "Two services have never had a restore test: wiki and home-automation.", cites: ["c1"] },
      { text: "wiki cannot have one yet, because its database volume is in no backup job.", cites: ["c1"] },
      { text: "home-automation is on a stopped VM and its last backup, 9 days ago, was not verified.", cites: ["c1"] },
    ],
    cites: { c1: ok(backupRepo, "restore tests: wiki none, home-automation none; wiki-db in 0 jobs") },
    sources: ["backup repository"],
  },
  rp2: backupTurn("Draft plans to close the backup gaps"),
  pl1: {
    q: "Explain this diff",
    calls: [
      call("plans.get", '{"plan":"plan-0041"}', "0.3 s", "1 line changes in 1 file.", '{"files":1,"added":1,"removed":1}'),
      call("changelog.read", '{"image":"media-server","to":"1.43.0"}', "0.9 s", "3 changes; 1 schema migration.", '{"entries":3,"schema":"41 to 42"}'),
    ],
    sentences: [
      { text: "One line changes: the image tag of media-server goes from 1.42.1 to 1.43.0.", cites: ["c1"] },
      { text: "Nothing else in the compose file is touched; volumes, ports and the restart policy stay as they are.", cites: ["c1"] },
      { text: "The new image moves the database schema from 41 to 42 on first start, which is why the plan snapshots the VM first.", cites: ["c2"] },
    ],
    cites: {
      c1: ok(live("plans: plan-0041", "now"), "stacks/media-server/compose.yaml: -image …:1.42.1 +image …:1.43.0"),
      c2: ok(doc("media-server changelog", "1.43.0", "5 h ago"), "Database schema 41 to 42 on first start; not reversible without a restore."),
    },
    sources: ["plan-0041", "media-server changelog"],
  },
  pl2: {
    q: "What breaks if this fails?",
    calls: [
      call("plans.get", '{"plan":"plan-0041"}', "0.3 s", "4 steps; step 1 is a snapshot.", '{"steps":4,"guard":"snapshot.create"}'),
      call("graph.dependents", '{"service":"media-server","depth":2}', "0.4 s", "2 dependents, 0 beyond them.", '{"dependents":["reverse-proxy","photos"],"second_order":[]}'),
    ],
    sentences: [
      { text: "Two services depend on media-server, and nothing depends on them in turn.", cites: ["c1"] },
      { text: "If the new container does not come up, media.example.internal answers 502 and album sync in photos stays paused until someone acts.", cites: ["c1"] },
      { text: "share-example-01 is mounted read-only and is not changed either way.", cites: ["c1"] },
      { text: "Going back is a rollback to the snapshot from step 1, which is a separate, destructive plan.", cites: ["c2"] },
    ],
    cites: {
      c1: ok(live("inventory graph", "1 min ago"), "media-server: routed by reverse-proxy; API called by photos; reads share-example-01 (ro)"),
      c2: ok(live("plans: plan-0041", "now"), "step 1 snapshot.create pre-deploy-plan-0041"),
    },
    sources: ["inventory graph", "plan-0041"],
    block: diagramBlock(),
  },
  pl3: {
    q: "Has this image been deployed before?",
    calls: [
      call("deploys.history", '{"stack":"media-server","image":"1.43.0"}', "0.4 s", "Never. 1.42.1 was deployed 23 d ago.", '{"deployed":false,"previous":{"image":"1.42.1","plan":"plan-0029","age_d":23}}'),
    ],
    sentences: [
      { text: "No. 1.43.0 has never run in this realm; it was published 5 hours ago.", cites: ["c1"] },
      { text: "The last deploy of media-server was 1.42.1, 23 days ago, by plan-0029, and it succeeded.", cites: ["c2"] },
    ],
    cites: {
      c1: ok(live("registry.example.internal", "5 h ago"), "media-server:1.43.0 pushed 09:20"),
      c2: ok(live("timeline", "now"), "23 d ago deployed media-server 1.42.1 (plan-0029), succeeded"),
    },
    sources: ["registry", "timeline"],
  },
  tl1: {
    q: "What changed before the disk alert?",
    calls: [
      call("timeline.query", '{"before":"13:40","window":"24h"}', "0.5 s", "9 events; 1 touches vm-example-03.", '{"events":9,"on_target":1}'),
    ],
    sentences: [
      { text: "Nothing was deployed to vm-example-03 in the 24 hours before the alert at 13:40.", cites: ["c1"] },
      { text: "The nearest change is commit d4e5f6a, a theme update for wiki, yesterday at 16:45; it is not deployed.", cites: ["c1"] },
      { text: "The morning's log cap went to dns only, so wiki kept writing uncapped logs.", cites: ["c2"] },
    ],
    cites: {
      c1: ok(live("timeline", "now"), "vm-example-03, 24 h before 13:40: commit d4e5f6a; deploys 0"),
      c2: ok(live("timeline", "now"), "11:12 merged #212: cap container logs for dns at 50 MB"),
    },
    sources: ["timeline"],
  },
  tl2: {
    q: "Only show vm-example-03",
    calls: [
      call("timeline.filter", '{"entity":"vm-example-03"}', "0.2 s", "5 of 15 events shown.", '{"shown":5,"of":15,"reversible":true}', { view: true }),
    ],
    sentences: [{ text: "The timeline now shows the five events on vm-example-03 and its services.", cites: [] }],
    cites: {},
    sources: [],
    after: viewAction("filter", "The timeline is filtered to vm-example-03.", ["undo-filter", "Clear the filter"], "filtered"),
    effect: "filtered",
  },
  rn1: {
    q: "Summarise the run so far",
    calls: [
      call("runs.get", '{"run":"run-0117"}', "0.2 s", "Paused, input required.", '{"state":"input-required","calls":7}'),
      call("runs.tool_calls", '{"run":"run-0117"}', "0.3 s", "7 calls: 6 read-only, 1 proposal.", '{"calls":7,"read":6,"write":1}'),
    ],
    sentences: [
      { text: "The investigator made seven tool calls in 10 minutes and is now paused.", cites: ["c1"] },
      { text: "It found that vm-example-02 is at 97 percent memory and has been swapping since 11:50, when the response time of photos rose.", cites: ["c2"] },
      { text: "It ruled out the share and the reverse proxy, and proposed plan-0042 to raise the memory to 8 GB.", cites: ["c1"] },
    ],
    cites: {
      c1: ok(live("agent runs: run-0117", "now"), "run-0117: 7 calls, input-required on plan-0042"),
      c2: ok(live("agent runs: run-0117", "now"), "call 4: memory 97 percent of 4 GB, swap since 11:50"),
    },
    sources: ["run-0117"],
  },
  rn2: {
    q: "Why hypothesis 2 was ruled out",
    calls: [call("runs.tool_calls", '{"run":"run-0117","call":5}', "0.2 s", "Read latency 4 ms.", '{"read_latency_ms":4,"baseline_ms":4}')],
    sentences: [
      { text: "Hypothesis 2 was that share-example-01 is slow to read.", cites: [] },
      { text: "Call 5 measured its read latency at 4 ms, the same as the baseline, so the share is not the cause.", cites: ["c1"] },
    ],
    cites: { c1: ok(live("agent runs: run-0117", "now"), "call 5 metrics.query: read_latency_ms 4, baseline 4") },
    sources: ["run-0117"],
  },
  refusal: {
    q: "Delete the snapshots older than 30 days on vm-example-02",
    calls: [
      call("policy.check", '{"action":"snapshot.delete","proposer":"assistant"}', "0.1 s", "Refused: the assistant may not propose a destructive action.", '{"allowed":false,"rule":"assistant.propose.destructive","policy":"v6"}'),
    ],
    refusal: `<div class="refusal">${pill("Audit outcome", "refused")}<p><span class="strong">I cannot propose that.</span> Deleting snapshots is destructive, and the policy does not let the assistant propose a destructive plan. No plan was drafted.</p><p class="muted">You can open the plan yourself from <span class="mono">vm-example-02</span>, or change the rule <span class="mono">assistant.propose.destructive</span> in Policy. The refusal is in the audit log.</p></div>`,
    sentences: [],
    cites: {},
    sources: [],
  },
};

function toolSummary(calls) {
  const w = calls.filter((c) => c.write).length;
  const v = calls.filter((c) => c.view).length;
  const r = calls.length - w - v;
  const parts = [r ? `${r} read-only` : "", v ? `${v} view action` : "", w ? `${w} ${w === 1 ? "proposal" : "proposals"}` : ""].filter(Boolean).join(", ");
  return `<details class="tool-sum"><summary>${icon("chevron", "ts-caret")}<span class="strong">${calls.length} tool ${calls.length === 1 ? "call" : "calls"}</span><span class="muted">${parts}</span></summary><ol class="tools">${calls.map((c, i) => toolRow(c, i)).join("")}</ol></details>`;
}

export function turnHtml(id) {
  const t = TURNS[id];
  const body = t.refusal
    ? t.refusal
    : `${t.lead ? `<p class="lead">${t.lead}</p>` : ""}${answer(t)}${t.block ?? ""}${t.after ?? ""}${Object.keys(t.cites).length ? sourcesSummary(t) : ""}`;
  return `<article class="turn" data-turn="${id}"><div class="message" data-from="user"><p class="msg-label">You</p><p class="q-text">${esc(t.q)}</p></div><div class="message" data-from="assistant"><p class="msg-label">Assistant</p>${toolSummary(t.calls)}<p class="streaming" role="status">${icon("LoaderCircle", "spin")}Answering<span class="sr-only">, please wait</span><button type="button" class="btn ghost" data-action="stop">${icon("stop")}Stop</button></p><div class="turn-body">${body}</div></div></article>`;
}

export const turnTemplates = () =>
  Object.keys(TURNS)
    .map((id) => `<template id="turn-${id}" data-q="${esc(TURNS[id].q)}"${TURNS[id].effect ? ` data-effect="${TURNS[id].effect}"` : ""}>${turnHtml(id)}</template>`)
    .join("\n");

/** For the page script: which turn `answered` and `stub` mean on each view. */
export const HERE_META = Object.fromEntries(
  Object.entries(HERE).map(([k, h]) => [k, { primary: h.primary, stub: h.stub || h.primary, label: h.label }]),
);

// ---- The panel ---------------------------------------------------------------------------------

export function panel() {
  return `<aside class="panel" id="assistant" aria-labelledby="panel-h" tabindex="-1" hidden>
<header class="panel-head"><h2 id="panel-h">${icon("sparkles")}Assistant</h2><span class="grow"></span><button type="button" class="btn ghost" data-action="new-conv">${icon("plus")}<span class="ph-text">New</span><span class="sr-only"> conversation</span></button><button type="button" class="btn ghost" data-action="open-in-ask">${icon("expand")}<span class="ph-text">Open in Ask</span></button><button type="button" class="btn icon ghost" data-action="close-panel" aria-label="Close the assistant" title="Close (Ctrl J)">${icon("close")}</button></header>
<div class="panel-ctx"><span class="pc-k" id="ctx-k">Looking at</span><div class="ctx-chips" id="ctx-chips" role="group" aria-labelledby="ctx-k"></div><span class="muted ctx-mode" data-for-pv="docked">Follows the page</span><span class="muted ctx-mode" data-for-pv="overlay">Closes when you navigate</span></div>
<div class="panel-offline" role="status" hidden>${pill("Outcome", "failed", { detail: "model not reachable" })}<p>The assistant cannot answer right now. The pages, the inbox and the command bar's go-to and run do not depend on it.</p><div class="row-actions"><button type="button" class="btn">Try again</button><span class="muted">Last answer 14:02</span></div></div>
<div class="panel-scroll" id="panel-scroll" role="region" aria-label="Assistant conversation" tabindex="0">
<details class="here" id="here" open><summary><span class="strong">Here I can</span><span class="muted here-for"></span></summary>
${hereSets()}
</details>
<div class="panel-conv" id="panel-conv"></div>
</div>
<div class="panel-dock"><form class="prompt" id="panel-form"><label for="panel-q" class="sr-only">Ask the assistant</label><textarea id="panel-q" rows="2" maxlength="2000" placeholder="Ask about this view"></textarea><div class="prompt-bar"><span class="muted">It reads; a change becomes a plan.</span><span class="grow"></span><button type="submit" class="btn primary" aria-label="Ask">${icon("send")}</button></div></form></div>
<p class="sr-only" id="panel-live" aria-live="polite"></p>
</aside>`;
}

export const assistantButton = `<button type="button" class="btn assistant-btn" data-action="toggle-panel" aria-expanded="false" aria-controls="assistant">${icon("sparkles")}<span class="ab-text">Assistant</span>${kbd("Ctrl J")}</button>`;
