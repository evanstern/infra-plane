// The content of an engine's management page, written once and placed by each option: as tabs
// (A), as sections of one report page (B), or split between a service's tabs and its Engine tab
// (C). Every section checks the engine's reported capabilities before it draws anything.
import * as D from "./fixture.mjs";
import {
  askBtn,
  card,
  diffView,
  esc,
  flag,
  fx,
  icon,
  inert,
  mono,
  origin,
  pill,
  planBtn,
  to,
} from "./kit.mjs";

const has = (e, cap) => e.caps[cap] === "reported" || e.caps[cap] === "partial";
const down = (e) => e.state[1] === "unreachable";

/** A table whose rows stack on a narrow screen: each cell carries its column label. */
export function table(caption, heads, rows, cls = "") {
  const th = heads.map((h) => `<th scope="col">${h}</th>`).join("");
  const tr = rows
    .map(
      (r) =>
        `<tr>${r.map((c, i) => (i === 0 ? `<th scope="row">${c}</th>` : `<td data-l="${esc(heads[i].replace(/<[^>]+>/g, ""))}"><span class="c">${c}</span></td>`)).join("")}</tr>`,
    )
    .join("");
  return `<div class="tbl-wrap"><table class="tbl stack-tbl${cls ? ` ${cls}` : ""}"><caption class="sr-only">${caption}</caption><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></div>`;
}

const empty = (title, body, extra = "") =>
  `<div class="e-empty"><p class="strong">${title}</p><p class="muted">${body}</p>${extra}</div>`;

export const personalMark = (e) =>
  e.personal
    ? `<span class="tag" title="A label only: every question searches this engine">${icon("user")}personal</span>`
    : "";
export const adapterMark = (e) => `<span class="tag mono">${e.adapter}</span>`;

// ---- Unreachable ---------------------------------------------------------------------------------------
export const unreachable = (e) =>
  down(e)
    ? `<div class="e-banner" role="status">${pill("Engine", "unreachable")}<div><p class="strong">Not reachable since ${e.since} (${e.sinceAgo}). ${e.failures} searches in a row failed: connection refused.</p><p>Answers go on without it and say so on their Sources line. What this page knows from infra-plane's own records still shows; what only the engine can report shows as last known.</p></div><div class="e-banner-actions"><button type="button" class="btn">Test the connection</button>${inert("Its inbox item", "btn")}</div></div>`
    : "";

// ---- Overview ------------------------------------------------------------------------------------------
export function capsCard(e) {
  const rows = D.CAPS.map(([k, label, status, unlocks]) => [
    `${label}${status === "proposed" ? ` <span class="tag">proposed</span>` : ""}`,
    pill("Capability", e.caps[k]),
    `<span class="muted">${esc(e.capNotes[k] ?? unlocks)}</span>`,
  ]);
  return card(
    "What this engine reports",
    table(
      `Capabilities ${e.name} reports`,
      ["Capability", "Reported", "What it means here"],
      rows,
      "compact",
    ),
    {
      meta: `From the <span class="mono">${e.adapter}</span> adapter's <span class="mono">capabilities()</span>`,
      flush: true,
    },
  );
}

export function factsCard(e, X) {
  const runs = e.runsOn
    ? X.runsOn(e)
    : `<span class="muted">${icon("external")} Outside the estate. infra-plane sees only its endpoint.</span>`;
  return card(
    "Engine",
    `<dl class="facts wide e-facts"><dt>Adapter</dt><dd>${adapterMark(e)} <span class="muted">${e.adapterNote}</span></dd><dt>Holds</dt><dd>${e.kind}${e.personal ? ` ${personalMark(e)} <span class="muted">a label only: every question searches it</span>` : ""}</dd><dt>Versions</dt><dd>${e.basis} <span class="muted">(${e.versionCell})</span></dd><dt>Last search</dt><dd>${esc(e.lastSearch)}</dd><dt>Latency</dt><dd>${down(e) ? `No answer since ${e.since}` : `${e.latency} <span class="muted">median, ${e.p95} at the 95th percentile, 7 days</span>`}</dd><dt>Runs on</dt><dd>${runs}</dd></dl>`,
  );
}

export function glance(e, X) {
  const row = (k, body, id, label) =>
    `<li><span class="g-k">${k}</span><span class="row-main">${body}</span>${to(id, `${label}${icon("chevron")}`, "btn ghost")}</li>`;
  const corpus = has(e, "corpus")
    ? `3 repositories, 696 entries ${pill("Sync", "behind", { count: 1 })} 64 knowledge entries, 12 documents`
    : `<span class="muted">This engine does not report its corpus.</span> A sample search is there.`;
  const rows = [
    row("Corpus", corpus, X.tab(e, "corpus"), "Corpus"),
    row(
      "Retrieval",
      `Cited ${e.citations7d} times in 7 days, in ${e.share} percent of answers${e.stale ? ` ${pill("Citation", "stale", { count: e.stale })}` : ""}${e.timeouts ? ` <span class="muted">${e.timeouts} timeouts</span>` : ""}`,
      X.tab(e, "retrieval"),
      "Retrieval",
    ),
    X.split
      ? ""
      : row(
          "Health",
          `${flag(e.state)} ${e.latency}${down(e) ? "" : " median"}`,
          X.tab(e, "health"),
          "Health",
        ),
    row(
      "Settings",
      `${D.SETTINGS[e.name].filter((s) => s[2] === "app").length} of ${D.SETTINGS[e.name].length} values set in app, the rest from ${e.adapter === "akashic" ? "the environment" : "the file"}`,
      X.tab(e, "settings"),
      "Settings",
    ),
  ].join("");
  return `<section class="card" aria-label="At a glance"><header class="card-head"><h2>At a glance</h2><span class="muted card-meta">One line per section</span></header><ul class="rows glance">${rows}</ul></section>`;
}

/** TASK-53: captured items for this engine. Drawn only when the adapter reports it can take writes. */
export function capture(e, _X, mode = "queue") {
  if (!has(e, "capture")) return "";
  if (mode === "line")
    return `<p class="e-capture-line">${icon("bell")}<span><span class="strong">${e.captureQueue} captured items wait for approval</span> <span class="muted">before they are written to ${e.name}. Approval is in the Inbox.</span></span>${inert("Open in the Inbox", "btn")}</p>`;
  const rows = D.CAPTURE.map(([kind, title, from, state, when]) => [
    `<span class="strong">${esc(title)}</span><span class="cell-note muted">${from}</span>`,
    `<span class="tag">${kind}</span>`,
    state.startsWith("waits")
      ? pill("Plan", "pending", { label: "waits for approval" })
      : `${pill("Outcome", "succeeded", { label: "written" })} <span class="mono muted">${state.split(", ")[1]}</span>`,
    `<span class="muted">${when}</span>`,
    state.startsWith("waits") ? inert("Review in the Inbox") : inert("Open the entry"),
  ]);
  return card(
    "Captured for this engine",
    table(`Captured items for ${e.name}`, ["Item", "Kind", "State", "When", ""], rows, "compact"),
    { meta: "Lessons and decisions written here after approval (TASK-53)", flush: true },
  );
}

// ---- Try a search: one query against this engine alone -------------------------------------------------
export function trySearch(e, opts = {}) {
  const h = D.HITS[e.name];
  if (down(e))
    return `<section class="card e-try" aria-label="Try a search"><header class="card-head"><h2>${opts.title ?? "Try a search"}</h2><span class="muted card-meta">One query against ${e.name} alone</span></header><div class="card-body"><form class="e-search"><label class="sr-only" for="try-${e.name}">Search ${e.name}</label><input id="try-${e.name}" type="text" value="guest network" disabled><button type="button" class="btn" disabled>${icon("search")}Search</button></form>${empty("No answer: connection refused", `The last search that answered was ${e.lastOk}.`)}</div></section>`;
  const versioned = e.adapter === "akashic" ? "Version" : "Version (updated_at)";
  const rows = h.hits.map(([id, title, version, rank], i) => [
    `<span class="mono muted">${i + 1}</span>`,
    `<span class="strong">${esc(title)}</span><span class="cell-note mono muted">${esc(id)}</span>`,
    `<span class="mono">${esc(version)}</span>`,
    `<span class="mono">${rank}</span>`,
    inert("Fetch"),
  ]);
  return `<section class="card e-try" aria-label="Try a search"><header class="card-head"><h2>${opts.title ?? "Try a search"}</h2><span class="muted card-meta">One query against ${e.name} alone. Nothing is recorded as an answer.</span></header><div class="card-body"><form class="e-search"><label class="sr-only" for="try-${e.name}">Search ${e.name}</label><input id="try-${e.name}" type="text" value="${esc(h.q)}"><button type="button" class="btn primary">${icon("search")}Search</button></form><p class="e-search-meta muted" role="status">${h.hits.length} hits in ${h.ms} ms, in the engine's own order. In an answer these are fused with the other engines' hits.</p></div>${table(`Hits from ${e.name} for ${h.q}`, ["#", "Hit", versioned, e.adapter === "akashic" ? "Score" : "Rank", ""], rows, "compact e-hits")}</section>`;
}

// ---- Corpus ----------------------------------------------------------------------------------------------
export function corpus(e, X) {
  if (!has(e, "corpus")) {
    const why = down(e)
      ? `${e.name} is not reachable, and its adapter (${e.adapter}) has no call that lists a corpus.`
      : `Its adapter, <span class="mono">${e.adapter}</span>, speaks search and fetch only: there is no call that lists what the server holds, how much, or how fresh it is.`;
    return `${empty("This engine does not report its corpus", `${why} What infra-plane can show instead is below: a search of this engine alone, and the documents answers have cited from it.`, `<p class="e-empty-links">${to(X.tab(e, "retrieval"), "Documents cited from it")}</p>`)}${trySearch(e, { title: "Sample search" })}`;
  }
  const repoRows = D.REPOS.map((r) => [
    `${icon("repo")}<span class="mono strong">${r.name}</span>${r.note ? `<span class="cell-note muted">${r.note}</span>` : ""}`,
    `<span class="muted">${r.source}</span>`,
    r.parsers.map((p) => `<span class="tag mono">${p}</span>`).join(" "),
    `<span class="mono">${r.commit}</span>`,
    `${pill("Sync", r.state)} <span class="muted">${r.synced}</span>`,
    `<span class="mono">${r.entries}</span>`,
    has(e, "reload") ? planBtn("Resync", "plan", "btn ghost") : "",
  ]);
  const know = D.KNOWLEDGE.map(
    ([k, n]) => `<li><span class="g-k">${k}</span><span class="row-main mono">${n}</span></li>`,
  ).join("");
  return `<div class="e-stack">
${card(
  "Repositories",
  table(
    "Repositories Akashic indexes",
    ["Repository", "Source", "Parsers", "Indexed commit", "Sync", "Entries", ""],
    repoRows,
    "e-repos",
  ),
  {
    meta: `From <span class="mono">list_repos</span>, read 2 min ago`,
    link: has(e, "reload") ? planBtn("Reload all", "plan") : "",
    flush: true,
  },
)}
<p class="muted note">Versions are as indexed: a commit pushed after the indexed one does not show a citation as stale until the next sync. Adding or removing a repository stays an Akashic command-line action; this page reads and can ask for a resync.</p>
<div class="svc-grid"><div class="svc-col">${card("Knowledge store", `<ul class="rows glance e-know">${know}</ul>`, { meta: "64 entries that no repository holds", flush: true })}</div><div class="svc-col">${card("Stored documents", `<dl class="facts wide"><dt>Documents</dt><dd class="mono">${D.DOCUMENTS.count}</dd><dt>Size</dt><dd class="mono">${D.DOCUMENTS.size}</dd><dt>Store</dt><dd>${D.DOCUMENTS.store}</dd><dt>Owned by</dt><dd>knowledge entries; a document is never deleted</dd></dl>`)}</div></div>
</div>`;
}

// ---- Retrieval --------------------------------------------------------------------------------------------
function bars(e) {
  const W = 560;
  const H = 120;
  const max = Math.max(...e.daily, 1);
  const bw = 28;
  const gap = (W - e.daily.length * bw) / (e.daily.length - 1);
  const rects = e.daily
    .map((v, i) => {
      const h = Math.max(2, Math.round((v / max) * (H - 36)));
      const x = (i * (bw + gap)).toFixed(1);
      const label =
        i === e.daily.length - 1 || v === max
          ? `<text x="${(i * (bw + gap) + bw / 2).toFixed(1)}" y="${H - 18 - h - 5}" text-anchor="middle">${v}</text>`
          : "";
      return `<rect x="${x}" y="${H - 18 - h}" width="${bw}" height="${h}" rx="3"><title>${14 - i === 1 ? "today" : `${13 - i} d ago`}: ${v} citations</title></rect>${label}`;
    })
    .join("");
  return `<figure class="e-chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Citations of ${e.name} per day over 14 days: ${e.daily.join(", ")}">${rects}<path d="M0 ${H - 17.5}H${W}" class="axis"/><text x="0" y="${H - 3}">14 d ago</text><text x="${W}" y="${H - 3}" text-anchor="end">today</text></svg><figcaption class="muted">Citations per day, 14 days. From infra-plane's own record of each answer, so it shows for any engine, reachable or not.</figcaption></figure>`;
}

export function retrieval(e) {
  const stat = (k, v, sub = "") =>
    `<div class="e-stat"><dt>${k}</dt><dd><span class="e-stat-v">${v}</span>${sub ? `<span class="muted e-stat-sub">${sub}</span>` : ""}</dd></div>`;
  const stats = `<dl class="e-stats">${stat("Share of answers", `${e.share}%`, "that cite it, 7 days")}${stat("Citations", e.citations7d, "7 days")}${stat("Stale", e.stale, e.adapter === "akashic" ? "as indexed" : "by version")}${stat("Gone", e.gone, "fetch says not found")}${stat("Timeouts", e.timeouts, "of searches, 7 days")}${stat("Latency", e.latency, `median; ${e.p95} p95`)}</dl>`;
  const cited = D.TOP_CITED[e.name].map(([id, version, n, state]) => [
    `<span class="mono">${esc(id)}</span>`,
    `<span class="mono muted">${esc(version)}</span>`,
    `<span class="mono">${n}</span>`,
    pill("Citation", state),
  ]);
  const misses = D.MISSES[e.name].map(([q, why, when]) => [
    `<span class="strong">${esc(q)}</span>`,
    `<span class="muted">${esc(why)}</span>`,
    `<span class="muted">${when}</span>`,
    inert("Open the answer", "nowrap"),
  ]);
  const evals = e.evals
    ? `<dl class="facts wide"><dt>Golden cases</dt><dd><span class="mono">${e.evals.cases}</span> expect a citation from ${e.name}</dd><dt>Passed</dt><dd>${pill("Outcome", "succeeded", { label: `${e.evals.pass} of ${e.evals.cases}` })}</dd><dt>Citation precision</dt><dd class="mono">${e.evals.precision}</dd><dt>Last run</dt><dd>${e.evals.last} ${inert("Answer quality")}</dd></dl>`
    : empty(
        "No golden case expects this engine",
        "Add a case that should cite it, and its precision shows here.",
        `<p class="e-empty-links">${inert("Answer quality")}</p>`,
      );
  return `<div class="e-stack">${stats}
<div class="svc-grid"><div class="svc-col">${card("Citations over time", bars(e))}${card("Most cited from this engine", table(`Most cited documents of ${e.name}`, ["Document", "Version", "Cited", "Newest check"], cited, "compact"), { meta: "7 days", flush: true })}</div><div class="svc-col">${card("Evaluation", evals, { meta: "TASK-52" })}${card("Where it did not help", table(`Questions ${e.name} did not help with`, ["Question", "Why", "When", ""], misses, "compact"), { meta: "Not cited, no hit or no answer in time", flush: true })}</div></div>
<p class="muted note">Every number here is counted by infra-plane from the answers it gave. None of it is asked of the engine, so the page is the same for a rich engine and a thin one.</p></div>`;
}

// ---- Health -----------------------------------------------------------------------------------------------
export function health(e) {
  const strip = Array.from({ length: 48 }, (_, i) => {
    const bad = down(e) ? i >= 17 : e.name === "open-brain" && [9, 23, 40].includes(i);
    return `<span data-s="${bad ? (down(e) ? "down" : "slow") : "ok"}"></span>`;
  }).join("");
  const checks = card(
    "Reachability",
    `<div class="e-strip" role="img" aria-label="${down(e) ? `Searches of the last 24 hours: answered until ${e.lastOk}, failed since` : e.name === "open-brain" ? "Searches of the last 24 hours: 3 half-hours with a timeout, the rest answered" : "Searches of the last 24 hours: all answered"}">${strip}</div><p class="muted e-strip-cap"><span>24 h ago</span><span>now</span></p><ul class="rows"><li>${flag(e.state)}<span class="row-main">search</span><span class="muted mono row-age">2 min ago</span></li><li>${down(e) ? pill("Capability", "unknown", { label: "not tried" }) : pill("Check", "up")}<span class="row-main">fetch</span><span class="muted mono row-age">${down(e) ? e.lastOk : "2 min ago"}</span></li>${has(e, "versions") && !down(e) ? `<li>${pill("Check", "up")}<span class="row-main">current version</span><span class="muted mono row-age">6 min ago</span></li>` : ""}</ul>`,
    { meta: "From every search and fetch infra-plane made" },
  );
  const metrics = has(e, "metrics")
    ? card(
        "Engine metrics",
        `<dl class="facts wide"><dt>build_context latency</dt><dd class="mono">140 ms median, 520 ms p95</dd><dt>Retrievers</dt><dd>lexical 12 ms, semantic 64 ms, relational 31 ms</dd><dt>Worker queue</dt><dd class="mono">0 waiting</dd><dt>Documents dropped</dt><dd class="mono">3 percent of packets over budget</dd></dl>`,
        { meta: `Read from its <span class="mono">/metrics</span>, 30 s ago` },
      )
    : card(
        "Engine metrics",
        empty(
          "This engine does not report metrics",
          "Latency and failures above are measured by infra-plane from outside.",
        ),
      );
  return `<div class="svc-grid"><div class="svc-col">${checks}</div><div class="svc-col">${metrics}</div></div>`;
}

// ---- Changes ----------------------------------------------------------------------------------------------
export function changes(e, X) {
  const rows = (
    down(e)
      ? [
          [
            "yesterday 22:41",
            "Engine",
            "unreachable",
            "Search failed: connection refused. An inbox item opened.",
          ],
          ["12 d ago", "Plan", "applied", "plan-0047: own deadline set to 3000 ms"],
          ["31 d ago", "Plan", "applied", "plan-0031: engine added from the file"],
        ]
      : e.adapter === "akashic"
        ? [
            ["today 13:42", "Sync", "synced", "infra synced to 3a9f2c1 by its pull loop"],
            ["today 13:58", "Plan", "pending", "Capture: 1 lesson waits for approval"],
            ["yesterday", "Plan", "applied", "plan-0049: own deadline set to 2500 ms, in app"],
            ["3 d ago", "Outcome", "succeeded", "Capture written: knowledge/runbook-0018"],
          ]
        : [
            [
              "2 d ago",
              "Plan",
              "applied",
              "plan-0048: results kept from one search set to 8, in app",
            ],
            ["19 d ago", "Plan", "applied", "plan-0036: engine added from the file"],
          ]
  )
    .map(
      ([when, f, s, text]) =>
        `<li>${pill(f, s)}<span class="row-main">${esc(text)}</span><span class="muted mono row-age">${when}</span></li>`,
    )
    .join("");
  return `<div class="e-stack">${capture(e, X)}${card("Changes", `<ul class="rows">${rows}</ul>`, { meta: "The timeline, filtered to this engine", link: inert("Open in the Timeline"), flush: true })}</div>`;
}

// ---- Settings ---------------------------------------------------------------------------------------------
export function settings(e) {
  const rows = D.SETTINGS[e.name].map(([k, v, from, editable, note, kind]) => [
    k,
    kind === "secret"
      ? `<span class="secret-ref">${icon("key")}<span class="mono">${v.replace("secret reference ", "")}</span></span><span class="cell-note muted">A reference to a secret by name. The value is never shown, here or to the assistant.</span>`
      : `<span class="mono">${esc(v)}</span>`,
    `${origin(from)}${note ? `<span class="cell-note muted">${esc(note)}</span>` : ""}`,
    editable
      ? `${planBtn(kind === "secret" ? "Change the reference" : "Edit", "plan", "btn ghost")}${from === "app" ? inert("Reset to the file", "e-reset") : ""}`
      : `<span class="muted">Fixed</span>`,
  ]);
  const fileNote =
    e.adapter === "akashic"
      ? "Akashic's own values come from the environment of the infra-plane server."
      : `This engine is entry ${e.name === "open-brain" ? 1 : 2} of the file named by <span class="mono">IP_MCP_SOURCES_FILE</span>.`;
  return `<div class="e-stack">
<p class="e-layers"><span class="strong">Where a value comes from.</span> ${fileNote} An edit made here is kept in an in-app layer over it (TASK-113): the file is never rewritten, and the in-app value wins until it is reset. ${origin("file")} ${origin("env")} ${origin("app")} ${origin("default")}</p>
${card("Settings", table(`Settings of ${e.name}`, ["Setting", "Value", "Comes from", "Change"], rows, "e-settings"), { meta: "Every change makes a plan", flush: true })}
${card(
  "Remove this engine",
  `<p>${e.adapter === "akashic" ? "Akashic is configured in the environment, so it cannot be removed here: a plan can only switch it off in the in-app layer." : "The entry stays in the file; the plan switches it off in the in-app layer, and answers stop searching it."} Answers that cited it keep their citations, shown as gone.</p><p class="e-actions">${planBtn(e.adapter === "akashic" ? "Switch off" : "Remove", "plan")}</p>`,
)}</div>`;
}

// ---- Add engine -------------------------------------------------------------------------------------------
const field = (id, label, control, hint = "", req = false) =>
  `<div class="e-field"><label for="${id}">${label}${req ? ` <span class="muted">required</span>` : ""}</label>${control}${hint ? `<p class="muted e-hint">${hint}</p>` : ""}</div>`;
const input = (id, value, extra = "") =>
  `<input id="${id}" type="text" value="${esc(value)}"${extra}>`;

export function addEngine(X) {
  const adapters = [
    [
      "source-mcp",
      "Any server with MCP search and fetch",
      "Reports: search, fetch, versions when the server gives updated_at",
      true,
    ],
    [
      "akashic",
      "An Akashic instance",
      "Reports: search, fetch, versions as indexed, corpus, freshness, reload, metrics, capture",
      false,
    ],
  ]
    .map(
      ([name, what, caps, on]) =>
        `<label class="e-adapter"${on ? " data-on" : ""}><input type="radio" name="adapter"${on ? " checked" : ""}><span class="e-adapter-body"><span class="mono strong">${name}</span><span>${what}</span><span class="muted">${caps}</span></span></label>`,
    )
    .join("");
  const step = (n, title, body, state = "") =>
    `<li class="e-step"${state ? ` data-state="${state}"` : ""}><h2><span class="e-step-n mono" aria-hidden="true">${n}</span><span class="sr-only">Step ${n}: </span>${title}</h2><div class="e-step-body">${body}</div></li>`;
  const form = `<div class="e-form">
${field("f-name", "Name", input("f-name", "team-notes"), "Shown on the Sources line of an answer. Letters, digits, underscore, dot, hyphen. Not a built-in name.", true)}
${field("f-url", "Endpoint", input("f-url", "https://notes.example.internal/mcp"), "The server's MCP endpoint. Use https for anything but a local test.", true)}
${field("f-token", "Token", `<select id="f-token"><option>IP_TEAM_NOTES_TOKEN</option><option>IP_OPEN_BRAIN_TOKEN</option><option>IP_TEAM_WIKI_TOKEN</option></select>`, `A secret reference, picked by name from Secrets. There is no field for the token itself. ${inert("Add a secret reference")}`, true)}
${field("f-kind", "Kind", `<select id="f-kind" disabled><option>document</option></select>`, "The only kind today.", true)}
<div class="e-field e-check"><input id="f-personal" type="checkbox"><label for="f-personal">Personal</label><p class="muted e-hint">A label, shown as (personal) on the Sources line. It changes no search: every question, from people and agents, searches this engine.</p></div>
${field("f-max", "Results kept from one search", input("f-max", "8", ` inputmode="numeric"`), "1 to 50. Default 10.")}
${field("f-timeout", "Own deadline for one call, ms", input("f-timeout", "3000", ` inputmode="numeric"`), "100 to 60000. The server-wide deadline still applies if it is sooner.")}
</div>`;
  const verify = `<form class="e-search"><label class="sr-only" for="f-q">Test query</label><input id="f-q" type="text" value="backup schedule"><button type="button" class="btn">${icon("search")}Run the test again</button></form>
<ul class="rows e-verify"><li>${pill("Check", "up", { label: "answered" })}<span class="row-main">search returned 3 hits</span><span class="muted mono row-age">212 ms</span></li><li>${pill("Check", "up", { label: "answered" })}<span class="row-main">fetch of the first hit returned its text</span><span class="muted mono row-age">148 ms</span></li><li>${pill("Capability", "reported")}<span class="row-main">versions: the server gives <span class="mono">updated_at</span></span></li><li>${pill("Capability", "not-reported")}<span class="row-main">corpus, freshness, reload, metrics, capture: not in this adapter</span></li></ul>
<p class="muted note">The test runs with the secret the reference names, on the server. Nothing is saved by running it.</p>`;
  return `<ol class="e-steps">
${step(1, "Pick an adapter", `<div class="e-adapters" role="radiogroup" aria-label="Adapter">${adapters}</div><p class="muted note">The list is the adapters this build has. The form below is drawn from the picked adapter's own schema.</p>`, "done")}
${step(2, `Fill the <span class="mono">source-mcp</span> form`, form, "done")}
${step(3, "Verify with a test search", verify, "current")}
${step(4, "Make a plan", `<p>Adding an engine writes configuration, so it is a plan: you see the change, approve it, and it is applied. Nothing is written by this button.</p><p class="e-actions">${planBtn("Add engine", "plan", "btn primary")}${to(X.list, "Cancel", "btn ghost")}</p>`)}
</ol>`;
}

// ---- The plan page a write opens -----------------------------------------------------------------------------
export function planPage(X) {
  const p = D.PLANS.add;
  const steps = p.steps
    .map(
      ([s, a], i) =>
        `<li><span class="mono muted">${i + 1}</span><span class="mono strong">${s}</span><span class="mono muted">${esc(a)}</span></li>`,
    )
    .join("");
  return `<div class="e-stack e-plan">
<p class="e-plan-state">${pill("Plan", "pending")}<span class="muted">Proposed by</span> <span class="strong">${D.OPERATOR}</span> <span class="muted">at 14:20. Expires 16:20.</span></p>
${card("What it does", `<p>${p.what}</p><ol class="e-plan-steps">${steps}</ol>`)}
${diffView(p.diff, "The change, as the plan holds it")}
<p class="e-actions"><button type="button" class="btn primary">Approve and apply</button><button type="button" class="btn">Reject</button>${askBtn("Ask about this plan")}</p>
<p class="muted note">Every write on an engine's page lands here as a plan of its own kind: add or remove an engine, change a setting, change a secret reference, resync a repository, reload an engine, send a captured item. This one is drawn for all of them. ${to(X.list, "Back to the engines")}</p></div>`;
}

// ---- An answer whose Sources line names its engines -------------------------------------------------------------
export function askPage(X) {
  const e = (name) => to(X.engine(name), `<span class="mono">${name}</span>`, "ss-engine");
  return `<div class="e-ask"><article class="turn"><div class="message" data-from="user"><p class="msg-label">You</p><p class="q-text">Where is the spare disk for pve-example-01, and is the wiki backed up?</p></div>
<div class="message" data-from="assistant"><p class="msg-label">Assistant</p><div class="answer"><span>The spare disk for pve-example-01 is on the shelf above the rack, in the grey box. <span class="chip-static">${pill("Citation", "supported", { label: "n1" })}</span> </span><span>wiki has no backup: no backup source holds one, <span class="chip-static">${pill("Citation", "supported", { label: "b1" })}</span> although its service page says it is backed up nightly. <span class="chip-static">${pill("Citation", "stale", { label: "d1" })}</span></span></div>
<div class="sources-summary e-sources"><span class="ss-label">Sources</span><span class="ss-list"><span class="ss-part"><span class="ss-k">Live</span> backups.subjects</span><span class="ss-part"><span class="ss-k">Engines</span> ${e("akashic")}, ${e("open-brain")} <span class="muted">(personal)</span></span><span class="ss-part ss-out"><span class="ss-k">Not searched</span> ${e("team-wiki")} <span class="muted">unreachable</span></span></span><span class="tally">${pill("Citation", "supported", { count: 2 })}${pill("Citation", "stale", { count: 1 })}</span></div></div></article>
<p class="muted note">An engine's name on the Sources line is a link to ${X.sourcesTo}. An engine that was configured but did not answer is named too, with the reason, so a missing citation is never silent.</p></div>`;
}

// ---- The engines table (A's list, C's external group) --------------------------------------------------------------
export function engineTable(X, names = D.ORDER, caption = "Context engines") {
  const rows = names.map((n) => {
    const e = D.ENGINES[n];
    const name = `${icon("engine")}<span class="mono strong">${n}</span>`;
    return [
      `${D.DRAWN.includes(n) ? to(X.engine(n), name, "ent") : inert(name, "ent")}${personalMark(e)}`,
      adapterMark(e),
      flag(e.state),
      `<span class="mono">${e.latency}</span>`,
      `${e.basis}`,
      `<span class="mono">${e.citations7d}</span> <span class="muted">in ${e.share}% of answers</span>`,
      e.flags
        .filter((f) => f[0] !== "Engine")
        .map((f) => flag(f))
        .join("") || `<span class="muted">nothing</span>`,
    ];
  });
  return table(
    caption,
    [
      "Engine",
      "Adapter",
      "State",
      "Last search latency",
      "Versions",
      "Citations, 7 days",
      "Needs you",
    ],
    rows,
    "e-engines",
  );
}

// ---- Coverage matrix, as confirmed, with what an option adds to the Documented column -----------------------------
export function matrix(X, opts = {}) {
  const head = D.COLS.map((c) => {
    const label = `<span>${c.label.replace("-", "-<wbr>")}</span>`;
    return `<th scope="col" class="mx-col" data-col="${c.key}">${c.key === "documented" && opts.docHead ? opts.docHead(label) : inert(label)}</th>`;
  }).join("");
  const rows = Object.entries(D.SERVICES)
    .map(([name, s]) => {
      const cells = s.coverage
        .map((st, i) => {
          const c = D.COLS[i];
          const [fam, state] = D.cellOf(c, st);
          const p = pill(fam, state, { compact: true, name: `${name}, ${c.label.toLowerCase()}` });
          const extra = c.key === "documented" ? (opts.docCell?.(name, p) ?? p) : p;
          return `<td class="mx-cell" data-col="${c.key}">${extra}</td>`;
        })
        .join("");
      const flags = s.flags.length
        ? s.flags.map((f) => flag(f)).join("")
        : `<span class="muted">nothing</span>`;
      const label = `${icon("stack")}<span class="mono">${name}</span>`;
      return `<tr><th scope="row"><span class="cell-main">${opts.rowLink?.(name, label) ?? inert(label, "ent")}${opts.rowMark?.(name) ?? ""}</span><span class="cell-note muted mono">${s.vm}${s.state === "stopped" ? ", stopped" : ""}</span></th>${cells}<td class="mx-flags">${flags}</td></tr>`;
    })
    .join("");
  const list = Object.keys(D.SERVICES)
    .map((name) => {
      const by = D.DOCUMENTED[name];
      return `<li><span class="mono strong">${name}</span><span class="doc-by">${by.length ? by.map(([en, n]) => `${to(X.engine(en), `<span class="mono">${en}</span>`)} <span class="mono muted">${n}</span>`).join(", ") : pill("Coverage", "gap", { label: "no document in any engine" })}</span></li>`;
    })
    .join("");
  return `<div class="tbl-wrap mx-wrap e-mx"><table class="tbl matrix"><caption class="sr-only">Coverage: each service against eight kinds of cover</caption><thead><tr><th scope="col">Service</th>${head}<th scope="col" class="mx-flags">Needs you</th></tr></thead><tbody>${rows}</tbody></table></div>
<section class="doc-list" aria-label="Documented by, per service"><h2>Documented by</h2><ul>${list}</ul></section>`;
}

/** The card a Documented cell opens: which engines hold documents about the service. */
export function docPop(X, name, foot = "") {
  const by = D.DOCUMENTED[name];
  const rows = by
    .map(
      ([en, n, what]) =>
        `<li>${to(X.engine(en), `${icon("engine")}<span class="mono">${en}</span>`, "ent")}<span class="mono">${n}</span><span class="muted">${what}</span></li>`,
    )
    .join("");
  return `<div class="doc-pop" role="dialog" aria-label="Documented: ${name}"><p class="doc-pop-h">${pill("Coverage", "covered", { label: "documented" })}<span class="mono strong">${name}</span><span class="muted">by ${by.length} engines</span></p><ul>${rows}</ul>${foot ? `<p class="doc-pop-foot">${foot}</p>` : ""}</div>`;
}

export { down, fx, has, mono };
