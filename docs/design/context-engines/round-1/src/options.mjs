// The three options. Each returns its screens, its tree and its assist profiles; the frame and the
// content of the sections are shared, so what differs between the files is only where things live.
import * as D from "./fixture.mjs";
import { app, tree, treeBar, treeRow, view } from "./frame.mjs";
import {
  askBtn,
  card,
  entityHeader,
  flag,
  icon,
  inert,
  pageHead,
  pill,
  planBtn,
  to,
} from "./kit.mjs";
import * as S from "./sections.mjs";

const E = D.ENGINES;
const cur = (label) => `<span aria-current="page">${label}</span>`;

/** Tabs as links: each tab is a screen of the mock-up. In the app they are the entity's tab routes. */
function tabs(name, list, current) {
  const row = list
    .map(([k, label, href, f]) => {
      const sel = k === current;
      const inner = `${label}${f ? flag(f, { compact: true, name: label }) : ""}`;
      return href
        ? `<a role="tab" href="#${href}" aria-selected="${sel}"${sel ? ' aria-current="page"' : ""}>${inner}</a>`
        : `<a role="tab" href="#" data-inert aria-selected="false">${inner}</a>`;
    })
    .join("");
  const curLabel = list.find(([k]) => k === current)[1];
  const id = `tm-${name}-${current}`;
  const menu = `<div class="tab-menu"><button type="button" class="btn tab-menu-btn" data-action="tab-menu" aria-haspopup="menu" aria-expanded="false" aria-controls="${id}"><span class="muted">Section</span><span class="strong">${curLabel}</span>${icon("chevronDown")}</button><ul class="tab-menu-list" id="${id}" role="menu" aria-label="Sections of ${name}" hidden>${list.map(([k, label, href, f]) => `<li role="none"><button type="button" role="menuitemradio" aria-checked="${k === current}"${href ? ` data-href="${href}"` : " disabled"}><span>${label}</span>${f ? flag(f) : ""}</button></li>`).join("")}</ul></div>`;
  return `<div class="tabs" role="tablist" aria-label="${name}">${row}</div>${menu}`;
}

const enginePills = (e) => [
  flag(e.state),
  S.personalMark(e),
  ...e.flags.filter((f) => f[0] !== "Engine").map((f) => flag(f)),
];
const engineActions = (e, X) => [
  S.has(e, "reload") ? planBtn("Reload", "plan") : "",
  to(X.tab(e, "corpus"), `${icon("search")}Try a search`, "btn"),
  askBtn(`Ask about ${e.name}`),
];

// ---- Assist profiles ---------------------------------------------------------------------------------------
const profiles = (listLabel, listIcon, extra = {}) => ({
  list: {
    id: "estate.engines",
    icon: listIcon,
    label: listLabel,
    tools: 12,
    suggestions: [
      ["Which engine do answers lean on most?", "read"],
      ["Compare akashic with open-brain on stale citations", "read"],
      ["Why was team-wiki not searched today?", "read"],
      ["Only show engines that need me", "ui"],
      ["Add an engine", "change"],
    ],
    limit: "The assistant can name a secret reference. It never sees, sets or shows a token.",
  },
  coverage: {
    id: "estate.coverage",
    icon: "realm",
    label: "Coverage",
    tools: 13,
    suggestions: [
      ["Which services have no document in any engine?", "read"],
      ["Which engine documents wiki?", "read"],
      ["Highlight services documented only in a personal engine", "ui"],
    ],
  },
  akashic: {
    id: "estate.engine",
    icon: "engine",
    label: "akashic",
    tools: 14,
    suggestions: [
      ["Search only akashic for vm-example-03", "read"],
      ["Why didn't you cite akashic for the wiki backup question?", "read"],
      ["Which repositories are behind, and what is missing?", "read"],
      ["Show the stale citations here", "ui"],
      ["Resync the infra repo", "change"],
      ["Send the disk lesson to akashic", "change"],
    ],
    limit:
      "Adding or removing a repository stays an Akashic command-line action. The assistant can ask for a resync, as a plan.",
  },
  "open-brain": {
    id: "estate.engine",
    icon: "engine",
    label: "open-brain",
    tools: 11,
    suggestions: [
      ["Search only open-brain for spare disk", "read"],
      ["Why didn't you cite open-brain for the UPS question?", "read"],
      ["What can this engine not tell you?", "read"],
      ["Raise its deadline to 5000 ms", "change"],
    ],
    limit:
      "This engine reports search and fetch only. The assistant cannot list its corpus, resync it or write to it.",
  },
  "team-wiki": {
    id: "estate.engine",
    icon: "engine",
    label: "team-wiki",
    tools: 11,
    suggestions: [
      ["When did team-wiki last answer, and what changed then?", "read"],
      ["Which answers since yesterday went without team-wiki?", "read"],
      ["Test the connection", "read"],
      ["Remove this engine", "change"],
    ],
    limit:
      "team-wiki is not reachable. Searches of it fail; questions about its record in infra-plane still work.",
  },
  add: {
    id: "estate.engine.add",
    icon: "plus",
    label: "Add engine",
    tools: 9,
    suggestions: [
      ["Explain the source-mcp fields", "read"],
      ["What does the test search prove?", "read"],
      ["Fill the form for a server at notes.example.internal", "ui"],
    ],
    limit:
      "The assistant can fill the form on this page and name a secret reference. It never asks for a token in chat.",
  },
  plan: {
    id: "plans.plan",
    icon: "plan",
    label: "plan-0052",
    tools: 9,
    suggestions: [
      ["Explain this change", "read"],
      ["What breaks if the engine stops answering?", "read"],
    ],
    limit: "On a plan page the assistant reads only.",
  },
  ask: {
    id: "ask",
    icon: "ask",
    label: "Ask",
    tools: 8,
    suggestions: [["Why was team-wiki not searched?", "read"]],
  },
  ...extra,
});

const common = (X, addCrumbs, opts = {}) => [
  view(
    "add",
    { here: "add", tree: opts.tree ?? true, title: "Add engine" },
    `${opts.tree === false ? S_crumbs(addCrumbs) : treeBar(addCrumbs)}${pageHead("Add engine", opts.addNote ?? "Pick an adapter, fill its form, verify with a test search. Then it makes a plan.", askBtn("Ask about adding an engine"))}${S.addEngine(X)}`,
  ),
  view(
    "plan",
    { here: "plan", tree: false, nav: "plans", title: "The plan a write opens" },
    `${S_crumbs([inert("Plans"), cur("plan-0052")])}${pageHead(D.PLANS.add.title, "A plan waits for your approval. Nothing runs until you approve and apply it.")}${S.planPage(X)}`,
  ),
  view(
    "ask",
    { here: "ask", tree: false, nav: "", title: "An answer's Sources line" },
    `${pageHead("Ask", "Answers cite the sources they draw on. The Sources line names the engines.")}${S.askPage(X)}`,
  ),
];
const S_crumbs = (items) =>
  `<nav aria-label="Breadcrumb" class="page-crumbs"><ol class="crumbs">${items.map((c) => `<li>${c}</li>`).join(`<li aria-hidden="true" class="sep">/</li>`)}</ol></nav>`;

// =============================================================================================================
// A. Engines as an Estate group
// =============================================================================================================
export function optionA() {
  const X = {
    list: "engines",
    engine: (n) => n,
    tab: (e, t) => (t === "overview" ? e.name : `${e.name}-${t}`),
    sourcesTo: "the engine's page in the Estate",
    runsOn: (e) =>
      `${to("service-akashic", `${icon("stack")}<span class="mono">${e.runsOn.stack}</span>`, "ent")} <span class="muted">on</span> ${inert(`${icon("vm")}<span class="mono">${e.runsOn.vm}</span>`, "ent")} <span class="muted">The stack's page links back here.</span>`,
  };
  const TABS = (e) => [
    ["overview", "Overview", X.tab(e, "overview"), S.down(e) ? e.state : null],
    ["corpus", "Corpus", X.tab(e, "corpus"), e.name === "akashic" ? ["Sync", "behind"] : null],
    ["retrieval", "Retrieval", X.tab(e, "retrieval")],
    ["health", "Health", X.tab(e, "health")],
    ["changes", "Changes", X.tab(e, "changes"), S.has(e, "capture") ? ["Plan", "pending"] : null],
    ["settings", "Settings", X.tab(e, "settings")],
  ];
  const head = (e) =>
    entityHeader({
      kind: "engine",
      kindLabel: "Context engine",
      name: e.name,
      crumbs: [to("engines", "Context engines"), cur(`engine ${e.name}`)],
      pills: enginePills(e),
      actions: engineActions(e, X),
    });
  const body = {
    overview: (e) =>
      `${S.unreachable(e)}<div class="svc-grid"><div class="svc-col">${S.factsCard(e, X)}${S.glance(e, X)}</div><div class="svc-col">${S.capsCard(e)}</div></div>${S.capture(e, X, "line")}`,
    corpus: (e) => S.corpus(e, X),
    retrieval: (e) => S.retrieval(e),
    health: (e) => `${S.unreachable(e)}${S.health(e)}`,
    changes: (e) => S.changes(e, X),
    settings: (e) => S.settings(e),
  };
  const engineViews = D.DRAWN.flatMap((n) =>
    Object.keys(body).map((t) =>
      view(
        X.tab(E[n], t),
        { here: n, title: `${n}: ${t}` },
        `${treeBar([to("coverage", "Estate"), to("engines", "Context engines"), cur(n)])}${head(E[n])}${tabs(n, TABS(E[n]), t)}<div class="tab-panel" role="tabpanel" aria-label="${t}">${body[t](E[n])}</div>`,
      ),
    ),
  );
  const groups = treeRow({
    kind: "engine",
    name: "Context engines",
    depth: 1,
    href: "engines",
    group: true,
    children: D.ORDER.map((n) =>
      treeRow({
        kind: "engine",
        name: n,
        depth: 2,
        href: D.DRAWN.includes(n) ? n : null,
        flags: E[n].flags,
        mark: E[n].personal
          ? `<span class="tree-mark" title="personal">${icon("user")}<span class="sr-only">personal</span></span>`
          : "",
      }),
    ).join(""),
  });
  const views = [
    view(
      "engines",
      { here: "list", title: "Context engines, the list" },
      `${treeBar([to("coverage", "Estate"), cur("Context engines")])}${pageHead("Context engines", `${D.REALM}: 4 engines on 2 adapters. Every question searches all of them.`, `<div class="head-actions">${to("add", `${icon("plus")}Add engine<span class="fx" data-effect="change">${icon("pencil")}makes a plan</span>`, "btn plan-btn")}${askBtn("Ask about the engines")}</div>`)}${S.engineTable(X)}<p class="muted note">An engine is whatever answers search and fetch behind the context-source port. Two instances of one adapter are two rows. A flag in the tree is the engine's top inbox item, as for any entity. ${to("ask", "An answer's Sources line links here")}</p>`,
    ),
    view(
      "coverage",
      { here: "coverage", title: "Coverage: who documents a service" },
      `${treeBar([inert("Estate"), cur("Coverage")])}${pageHead("Coverage", `${D.REALM}: 8 services against 8 kinds of cover.`, askBtn("Ask about coverage"))}${S.matrix(
        X,
        {
          docCell: (name, p) =>
            name === "wiki"
              ? `<span class="doc-anchor"><button type="button" class="doc-btn" aria-expanded="true" aria-label="wiki, documented: by 3 engines">${p}</button>${S.docPop(X, "wiki", "A document about wiki is stale. The cell stays one pill; the card names the engines.")}</span>`
              : p,
        },
      )}<p class="muted note mx-note">Drawn with the card of wiki's Documented cell open, as on hover or focus. Each engine name opens that engine's page. The cell itself does not change: one pill, as confirmed.</p>`,
    ),
    ...engineViews,
    view(
      "service-akashic",
      { here: "coverage", title: "The stack that runs Akashic, linking back" },
      `${treeBar([])}${entityHeader({ kind: "service", kindLabel: "Service", name: "akashic", crumbs: [inert(D.NODE.name), inert("vm-example-03"), cur("stack akashic")], pills: [pill("VM", "running"), pill("Verification", "verified")], actions: [`<button type="button" class="btn">Restart</button>`, askBtn("Ask about akashic")] })}${tabs("akashic", [["overview", "Overview", "service-akashic"], ...["Backups", "Health", "Changes", "Dependencies", "Logs", "Docs", "Secrets"].map((l) => [l, l, null])], "overview")}<div class="tab-panel" role="tabpanel" aria-label="overview"><div class="svc-grid"><div class="svc-col">${card("Serves knowledge", `<p class="serves">${icon("engine")}<span>This stack runs the context engine ${to("akashic", `<span class="mono">akashic</span>`, "ent")}. ${flag(E.akashic.state)}</span></p><p class="muted">What it indexes, how answers use it and its settings are on the engine's page. Its containers, backups, logs and secrets are here.</p>`, { link: to("akashic", `Open the engine${icon("chevron")}`, "btn ghost") })}</div><div class="svc-col">${card("Placement", `<dl class="facts wide"><dt>Node</dt><dd class="mono">${D.NODE.name}</dd><dt>VM</dt><dd class="mono">vm-example-03</dd><dt>Stack</dt><dd><span class="mono">akashic</span> 2 containers</dd></dl>`)}</div></div><p class="muted note">The rest of the service page is as confirmed and is not redrawn here.</p></div>`,
    ),
    ...common(X, [to("coverage", "Estate"), to("engines", "Context engines"), cur("Add engine")]),
  ];
  return {
    key: "a",
    title: "A. Engines as an Estate group",
    home: "engines",
    views,
    html: app({
      home: "coverage",
      views,
      treeHtml: tree("coverage", {
        groups,
        note: "A flag is the entity's top inbox item; the number counts the rest. Context engines sit under the realm, beside the shares.",
      }),
      profiles: profiles("Context engines", "engine"),
    }),
  };
}

// =============================================================================================================
// B. Engines as a knowledge lens of the Estate
// =============================================================================================================
export function optionB() {
  const X = {
    list: "knowledge",
    engine: (n) => n,
    tab: (e, t) => (t === "overview" ? e.name : `${e.name}-${t}`),
    sourcesTo: "the engine's report page under Estate, Knowledge",
    runsOn: (e) =>
      `${inert(`${icon("stack")}<span class="mono">${e.runsOn.stack}</span>`, "ent")} <span class="muted">on</span> ${inert(`${icon("vm")}<span class="mono">${e.runsOn.vm}</span>`, "ent")}`,
  };
  const lens = (current) =>
    `<nav class="report-tabs lens-tabs" aria-label="Views of the estate">${current === "coverage" ? `<a href="#coverage" aria-current="page">Coverage</a>` : to("coverage", "Coverage")}${current === "knowledge" ? `<a href="#knowledge" aria-current="page">Knowledge</a>` : to("knowledge", "Knowledge")}</nav>`;
  const LCOLS = [
    "Reachable",
    "Search",
    "Versions",
    "Corpus",
    "Freshness",
    "Citation quality",
    "Personal",
  ];
  const quality = {
    akashic: ["supported", "95%"],
    "akashic-lab": ["supported", "100%"],
    "open-brain": ["supported", "95%"],
    "team-wiki": ["stale", "last known"],
  };
  const fresh = {
    akashic: pill("Sync", "behind", {
      compact: true,
      name: "akashic, freshness: 1 of 3 repositories",
    }),
    "akashic-lab": pill("Sync", "synced", { compact: true, name: "akashic-lab, freshness" }),
  };
  const cell = (n, col) => {
    const e = E[n];
    const cp = (k) =>
      pill("Capability", e.caps[k], { compact: true, name: `${n}, ${col.toLowerCase()}` });
    if (col === "Reachable") return flag(e.state, { compact: true, name: `${n}, reachable` });
    if (col === "Search") return cp("search");
    if (col === "Versions")
      return `${cp("versions")}<span class="lens-sub muted">${e.versionCell}</span>`;
    if (col === "Corpus") return cp("corpus");
    if (col === "Freshness") return fresh[n] ?? cp("freshness");
    if (col === "Citation quality")
      return `${pill("Citation", quality[n][0], { compact: true, name: `${n}, citations supported: ${quality[n][1]}` })}<span class="lens-sub mono muted">${quality[n][1]}</span>`;
    return e.personal
      ? `<span class="tag">${icon("user")}personal</span>`
      : `<span class="muted" aria-label="not personal">-</span>`;
  };
  const lensRows = D.ORDER.map((n) => {
    const e = E[n];
    const name = `${icon("engine")}<span class="mono">${n}</span>`;
    return `<tr><th scope="row"><span class="cell-main">${D.DRAWN.includes(n) ? to(n, name, "ent") : inert(name, "ent")}</span><span class="cell-note muted mono">${e.adapter}</span></th>${LCOLS.map((c) => `<td class="mx-cell lens-cell" data-l="${c}"><span class="c">${cell(n, c)}</span></td>`).join("")}<td class="mx-flags">${e.flags.map((f) => flag(f)).join("") || `<span class="muted">nothing</span>`}</td></tr>`;
  }).join("");
  const lensTable = `<div class="tbl-wrap lens-wrap"><table class="tbl matrix lens stack-tbl"><caption class="sr-only">Knowledge: each engine against what it can report</caption><thead><tr><th scope="col">Engine</th>${LCOLS.map((c) => `<th scope="col" class="mx-col"><span>${c}</span></th>`).join("")}<th scope="col" class="mx-flags">Needs you</th></tr></thead><tbody>${lensRows}</tbody></table></div>
<details class="legend" open><summary>Legend: a cell is a pill without its label</summary><div class="legend-pills">${[
    ["Engine", "reachable"],
    ["Engine", "unreachable"],
    ["Capability", "reported"],
    ["Capability", "partial"],
    ["Capability", "not-reported"],
    ["Capability", "unknown"],
    ["Sync", "synced"],
    ["Sync", "behind"],
    ["Citation", "supported"],
    ["Citation", "stale"],
  ]
    .map(([f, s]) => pill(f, s))
    .join("")}</div></details>`;
  const byRows = Object.keys(D.SERVICES).map((s) => {
    const by = Object.fromEntries(D.DOCUMENTED[s].map(([n, c]) => [n, c]));
    return [
      `${icon("stack")}<span class="mono">${s}</span>`,
      ...D.ORDER.map((n) =>
        by[n] ? `<span class="mono">${by[n]}</span>` : `<span class="muted">-</span>`,
      ),
      D.DOCUMENTED[s].length
        ? pill("Coverage", "covered", { label: "documented" })
        : pill("Coverage", "gap", { label: "no document" }),
    ];
  });
  const section = (id, title, meta, body) =>
    `<section class="r-section" id="${id}" aria-labelledby="${id}-h"><h2 id="${id}-h">${title}${meta ? `<span class="muted r-meta">${meta}</span>` : ""}</h2>${body}</section>`;
  const SECTIONS = (e) =>
    [
      [
        "overview",
        "Overview",
        "",
        `${S.unreachable(e)}<div class="svc-grid"><div class="svc-col">${S.factsCard(e, X)}</div><div class="svc-col">${S.capsCard(e)}</div></div>`,
      ],
      [
        "corpus",
        "Corpus",
        S.has(e, "corpus") ? "What it indexes" : "Not reported",
        S.has(e, "corpus")
          ? S.corpus(e, X)
          : `<div class="e-empty"><p class="strong">This engine does not report its corpus</p><p class="muted">Its adapter, <span class="mono">${e.adapter}</span>, speaks search and fetch only. Use Try a search at the top of the page to judge it.</p></div>`,
      ],
      ["retrieval", "Retrieval", "How answers use it", S.retrieval(e)],
      ["health", "Health", "", S.health(e)],
      S.has(e, "capture") ? ["capture", "Captured", "TASK-53", S.capture(e, X)] : null,
      ["settings", "Settings", "", S.settings(e)],
    ].filter(Boolean);
  const enginePage = (n) => {
    const e = E[n];
    const secs = SECTIONS(e);
    const onPage = `<nav class="r-nav" aria-label="Sections of this page">${secs.map(([k, label]) => to(k === "overview" ? `${n}-overview` : `${n}-${k}`, label, "chip-btn")).join("")}</nav>`;
    return view(
      n,
      {
        here: n,
        tree: false,
        title: `${n}: the report page`,
        anchors: secs.map(([k]) => `${n}-${k}`),
      },
      `${S_crumbs([to("coverage", "Estate"), to("knowledge", "Knowledge"), cur(n)])}<div class="page-head r-head"><div><h1 class="mono">${icon("engine")}${n}</h1><p class="r-pills">${enginePills(e).join("")}${S.adapterMark(e)}</p></div><div class="head-actions">${S.has(e, "reload") ? planBtn("Reload", "plan") : ""}${askBtn(`Ask about ${n}`)}</div></div>${S.trySearch(e)}${onPage}${secs.map(([k, label, meta, body]) => section(`${n}-${k}`, label, meta, body)).join("")}`,
    );
  };
  const views = [
    view(
      "knowledge",
      { here: "list", title: "Estate, Knowledge: the lens", anchors: ["documented-by"] },
      `${treeBar([inert("Estate"), cur("Knowledge")])}${pageHead("Knowledge", `${D.REALM}: 4 engines against 7 things an engine can report.`, `<div class="head-actions">${to("add", `${icon("plus")}Add engine<span class="fx" data-effect="change">${icon("pencil")}makes a plan</span>`, "btn plan-btn")}${askBtn("Ask about the engines")}</div>`)}${lens("knowledge")}${lensTable}<p class="muted note">A second view of the Estate page, beside Coverage. Engines are not entities: the tree is unchanged. A row opens the engine's report page.</p><section class="r-section" id="documented-by" aria-labelledby="documented-by-h"><h2 id="documented-by-h">Documented by<span class="muted r-meta">The Documented column of Coverage, opened: documents about each service, per engine</span></h2>${S.table("Documents about each service, per engine", ["Service", ...D.ORDER.map((n) => `<span class="mono">${n}</span>`), "Documented"], byRows, "compact e-by")}</section>`,
    ),
    view(
      "coverage",
      { here: "coverage", title: "Coverage: who documents a service" },
      `${treeBar([inert("Estate"), cur("Coverage")])}${pageHead("Coverage", `${D.REALM}: 8 services against 8 kinds of cover.`, askBtn("Ask about coverage"))}${lens("coverage")}${S.matrix(
        X,
        {
          docHead: (label) =>
            to("documented-by", label, "", `title="Open Documented by: this column, per engine"`),
          docCell: (name, p) =>
            name === "wiki"
              ? `<a class="doc-btn" href="#documented-by" aria-label="wiki, documented: open Documented by">${p}</a>`
              : p,
        },
      )}<p class="muted note mx-note">The Documented heading, and each of its cells, opens ${to("documented-by", "Documented by")} in the Knowledge view: the column across the estate with one column per engine. No hover card; a column heading already opens its report in the confirmed design.</p>`,
    ),
    ...D.DRAWN.map(enginePage),
    ...common(X, [to("coverage", "Estate"), to("knowledge", "Knowledge"), cur("Add engine")], {
      tree: false,
      addNote:
        "The same four steps as option A; only the way in differs. Pick an adapter, fill its form, verify with a test search. Then it makes a plan.",
    }),
  ];
  return {
    key: "b",
    title: "B. Engines as a knowledge lens of the Estate",
    home: "knowledge",
    views,
    html: app({
      home: "coverage",
      views,
      treeHtml: tree("coverage"),
      profiles: profiles("Knowledge", "realm"),
    }),
  };
}

// =============================================================================================================
// C. Engines on the workload, knowledge on the service
// =============================================================================================================
export function optionC() {
  const X = {
    list: "external",
    split: true,
    engine: (n) => (n === "akashic" ? "akashic-engine" : n),
    tab: (e, t) =>
      e.name === "akashic"
        ? {
            overview: "akashic",
            corpus: "akashic-engine",
            retrieval: "akashic-engine-retrieval",
            settings: "akashic-engine-settings",
            health: "akashic-health",
          }[t]
        : t === "overview"
          ? e.name
          : `${e.name}-${t}`,
    sourcesTo: "the Engine tab of the service that runs it, or to the external engine's page",
    runsOn: () => `<span class="muted">This service.</span>`,
  };
  const engineMark = `<span class="tree-mark engine-mark" title="Serves knowledge">${icon("engine")}<span class="sr-only">serves knowledge</span></span>`;
  // The service page of the stack that runs Akashic: nine concerns, eight tabs.
  const SVC_TABS = [
    ["overview", "Overview", "akashic"],
    ["backups", "Backups", null],
    ["health", "Health", "akashic-health"],
    ["changes", "Changes", null],
    ["deps", "Dependencies", null],
    ["logs", "Logs", null],
    ["docs", "Docs", null],
    ["engine", "Engine", "akashic-engine", ["Sync", "behind"]],
  ];
  const svcHead = entityHeader({
    kind: "service",
    kindLabel: "Service",
    name: "akashic",
    crumbs: [inert(D.NODE.name), inert("vm-example-03"), cur("stack akashic")],
    pills: [
      pill("VM", "running"),
      pill("Verification", "verified"),
      `<span class="tag">${icon("engine")}serves knowledge</span>`,
      flag(["Sync", "behind", "1 repo"]),
    ],
    actions: [
      `<button type="button" class="btn">Restart</button>`,
      planBtn("Reload", "plan"),
      askBtn("Ask about akashic"),
    ],
  });
  const sub = (current) =>
    `<nav class="report-tabs engine-sub" aria-label="Sections of the Engine tab">${[
      ["akashic-engine", "Corpus"],
      ["akashic-engine-retrieval", "Retrieval"],
      ["akashic-engine-settings", "Settings"],
    ]
      .map(([id, l]) =>
        id === current ? `<a href="#${id}" aria-current="page">${l}</a>` : to(id, l),
      )
      .join("")}</nav>`;
  const svc = (id, tab, title, body) =>
    view(
      id,
      { here: "akashic", title },
      `${treeBar([])}${svcHead}${tabs("akashic", SVC_TABS, tab)}<div class="tab-panel" role="tabpanel" aria-label="${tab}">${body}</div>`,
    );
  const a = E.akashic;
  const folded = card(
    "Secrets",
    `<ul class="rows"><li><span class="secret-ref">${icon("key")}<span class="mono">AKASHIC_KEY_ENCRYPTION_KEY</span></span><span class="row-main muted">rotated 210 d ago</span></li><li><span class="secret-ref">${icon("key")}<span class="mono">AKASHIC_DB_PASSWORD</span></span><span class="row-main muted">rotated 210 d ago</span></li></ul>`,
    { meta: "Folded here: Engine is this page's eighth tab" },
  );
  const extTabs = (e) => [
    ["overview", "Overview", X.tab(e, "overview"), S.down(e) ? e.state : null],
    ["corpus", "Corpus", X.tab(e, "corpus")],
    ["retrieval", "Retrieval", X.tab(e, "retrieval")],
    ["health", "Health", X.tab(e, "health")],
    ["settings", "Settings", X.tab(e, "settings")],
  ];
  const extBody = {
    overview: (e) =>
      `${S.unreachable(e)}<div class="svc-grid"><div class="svc-col">${S.factsCard(e, X)}${S.glance({ ...e }, { ...X, split: false })}</div><div class="svc-col">${S.capsCard(e)}</div></div>`,
    corpus: (e) => S.corpus(e, X),
    retrieval: (e) => S.retrieval(e),
    health: (e) => `${S.unreachable(e)}${S.health(e)}`,
    settings: (e) => S.settings(e),
  };
  const EXT = ["open-brain", "team-wiki"];
  const extViews = EXT.flatMap((n) =>
    Object.keys(extBody).map((t) =>
      view(
        X.tab(E[n], t),
        { here: n, title: `${n}: ${t}` },
        `${treeBar([to("coverage", "Estate"), to("external", "External engines"), cur(n)])}${entityHeader({ kind: "engine", kindLabel: "External engine", name: n, crumbs: [to("external", "External engines"), cur(`engine ${n}`)], pills: [...enginePills(E[n]), `<span class="tag">${icon("external")}outside the estate</span>`], actions: engineActions(E[n], X).slice(1) })}${tabs(n, extTabs(E[n]), t)}<div class="tab-panel" role="tabpanel" aria-label="${t}">${extBody[t](E[n])}</div>`,
      ),
    ),
  );
  const groups = treeRow({
    kind: "external",
    name: "External engines",
    depth: 1,
    href: "external",
    group: true,
    children: EXT.map((n) =>
      treeRow({ kind: "engine", name: n, depth: 2, href: n, flags: E[n].flags }),
    ).join(""),
  });
  const views = [
    view(
      "coverage",
      { here: "coverage", title: "Estate: the engine mark, and who documents a service" },
      `${treeBar([inert("Estate"), cur("Coverage")])}${pageHead("Coverage", `${D.REALM}: 8 services against 8 kinds of cover.`, askBtn("Ask about coverage"))}${S.matrix(
        X,
        {
          rowLink: (name, label) => (name === "akashic" ? to("akashic", label, "ent") : null),
          rowMark: (name) => (name === "akashic" ? engineMark : ""),
          docCell: (name, p) =>
            name === "wiki"
              ? `<span class="doc-anchor"><button type="button" class="doc-btn" aria-expanded="true" aria-label="wiki, documented: by 3 engines">${p}</button>${S.docPop(X, "wiki", "The full list is on wiki's Docs tab, grouped by engine.")}</span>`
              : p,
        },
      )}<p class="muted note mx-note">A service that serves knowledge carries the engine mark, here and in the tree. The Documented card names each engine by the thing that runs it: akashic opens the service's Engine tab, the others open an external engine's page. ${to("external", "External engines")}</p>`,
    ),
    view(
      "external",
      { here: "list", title: "External engines, the group page" },
      `${treeBar([to("coverage", "Estate"), cur("External engines")])}${pageHead("External engines", "Engines that no workload in the estate runs. infra-plane sees only their endpoints.", `<div class="head-actions">${to("add", `${icon("plus")}Add engine<span class="fx" data-effect="change">${icon("pencil")}makes a plan</span>`, "btn plan-btn")}${askBtn("Ask about the engines")}</div>`)}${S.engineTable(X, [...EXT, "akashic-lab"], "External engines")}<section class="card also" aria-label="Engines that run in the estate"><header class="card-head"><h2>Also serving knowledge, from the estate</h2><span class="muted card-meta">Not in this group: each lives on the service that runs it</span></header><ul class="rows"><li>${to("akashic-engine", `${icon("stack")}<span class="mono">akashic</span>`, "ent")}${engineMark}<span class="row-main muted mono">vm-example-03</span>${flag(a.state)}${flag(["Sync", "behind", "1 repo"])}${to("akashic-engine", `Engine tab${icon("chevron")}`, "btn ghost")}</li></ul></section><p class="muted note">There is no one list of all engines in this option: the estate's engines are found by their mark. akashic-lab has no workload here, so a second Akashic instance lands in this group while the first is a service.</p>`,
    ),
    svc(
      "akashic",
      "overview",
      "akashic, the service: Overview",
      `<div class="svc-grid"><div class="svc-col">${card("Serves knowledge", `<p class="serves">${icon("engine")}<span>This service is a context engine. ${flag(a.state)} Cited ${a.citations7d} times in 7 days, in ${a.share} percent of answers.</span></p>${S.capture(a, X, "line")}`, { link: to("akashic-engine", `Engine tab${icon("chevron")}`, "btn ghost") })}${S.glance(a, X)}</div><div class="svc-col">${card("Placement", `<dl class="facts wide"><dt>Node</dt><dd class="mono">${D.NODE.name}</dd><dt>VM</dt><dd class="mono">vm-example-03</dd><dt>Stack</dt><dd><span class="mono">akashic</span> 2 containers: akashic, akashic-db</dd></dl>`)}${folded}</div></div><p class="muted note">A service page has eight tabs at most (SPEC §7.2). Engine is the eighth here, so Secrets folds into the Overview as a section.</p>`,
    ),
    svc(
      "akashic-health",
      "health",
      "akashic, the service: Health (workload and engine)",
      `<div class="e-stack">${card("Checks", `<ul class="rows"><li>${pill("Check", "up")}<span class="row-main">akashic http</span><span class="muted mono row-age">20 s ago</span></li><li>${pill("Check", "up")}<span class="row-main">akashic-db accepts connections</span><span class="muted mono row-age">20 s ago</span></li><li>${pill("Expiry", "valid")}<span class="row-main">certificate, 71 days</span><span class="muted mono row-age">1 h ago</span></li></ul>`, { meta: "The workload: as on any service" })}${S.health(a)}<p class="muted note">Workload concerns stay on the service's own tabs: its checks here, its database backups on Backups, its logs on Logs. Reachability as an engine and its own metrics are drawn here too, because they are health; the Engine tab holds only knowledge.</p></div>`,
    ),
    svc(
      "akashic-engine",
      "engine",
      "akashic, the Engine tab: corpus",
      `${sub("akashic-engine")}<div class="engine-caps">${D.CAPS.map(([k, label]) => `<span class="cap-chip">${pill("Capability", a.caps[k], { compact: true, name: label })}${label}</span>`).join("")}</div>${S.corpus(a, X)}${S.trySearch(a)}`,
    ),
    svc(
      "akashic-engine-retrieval",
      "engine",
      "akashic, the Engine tab: retrieval",
      `${sub("akashic-engine-retrieval")}${S.retrieval(a)}${S.capture(a, X)}`,
    ),
    svc(
      "akashic-engine-settings",
      "engine",
      "akashic, the Engine tab: settings",
      `${sub("akashic-engine-settings")}${S.settings(a)}`,
    ),
    ...extViews,
    ...common(
      X,
      [to("coverage", "Estate"), to("external", "External engines"), cur("Add engine")],
      {
        addNote:
          "The same four steps as option A. An engine added here lands in External engines until a workload in the estate is linked to it.",
      },
    ),
  ];
  return {
    key: "c",
    title: "C. Engines on the workload, knowledge on the service",
    home: "coverage",
    views,
    html: app({
      home: "coverage",
      views,
      treeHtml: tree("coverage", {
        groups,
        service: (s) =>
          s === "akashic" ? { href: "akashic", mark: engineMark, flags: [["Sync", "behind"]] } : {},
        note: "A flag is the entity's top inbox item; the number counts the rest. The mark beside a service says it serves knowledge.",
      }),
      profiles: profiles("External engines", "external"),
    }),
  };
}
