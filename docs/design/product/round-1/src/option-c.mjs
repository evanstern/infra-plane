// Option C, Estate: entity-first. Home is the coverage matrix; an estate tree is always present on
// wide screens; every feature is a tab on the entity page; a command bar goes, runs and asks.
import * as F from "./fixture.mjs";
import {
  actor,
  answer,
  crumbs,
  ent,
  esc,
  flag,
  go,
  icon,
  inert,
  kbd,
  pageHead,
  pill,
  sourcesSummary,
} from "./parts.mjs";
import {
  backupsSummary,
  backupsTable,
  photosHeader,
  photosSections,
  planCard,
  runBody,
  scopeChip,
  timelineBody,
} from "./screens.mjs";
import { hoverCard, page, screen, skip, themeToggle, wordmark } from "./shell.mjs";
import { findState } from "./states.mjs";

const RANK = F.INBOX.map((i) => `${i.pill[0]}:${i.pill[1]}`);
const rank = (f) => {
  const i = RANK.indexOf(`${f[0]}:${f[1]}`);
  return i === -1 ? 99 : i;
};
const byRank = (flags) => [...flags].sort((a, b) => rank(a) - rank(b));

// ---- Estate tree -----------------------------------------------------------------------------------

/** The top flag of an entity as a compact pill, with a count of the rest. */
function treeFlags(flags, name) {
  if (!flags.length) return "";
  const [top, ...rest] = byRank(flags);
  return `<span class="tree-flags">${flag(top, { compact: true, name })}${rest.length ? `<span class="mono tree-more" aria-label="and ${rest.length} more">+${rest.length}</span>` : ""}</span>`;
}

function treeRow({ kind, name, depth, link, flags = [], state = "", children = "" }) {
  const toggle = children
    ? `<button type="button" class="tree-toggle" data-action="tree-toggle" aria-expanded="true" aria-label="Collapse ${name}">${icon("chevronDown")}</button>`
    : `<span class="tree-toggle" aria-hidden="true"></span>`;
  const label = `${icon(kind)}<span class="mono tree-name">${name}</span>`;
  return `<li><div class="tree-row" style="--depth:${depth}">${toggle}${link ? link(label) : inert(label, "tree-link")}${state}${treeFlags(flags, name)}</div>${children ? `<ul>${children}</ul>` : ""}</li>`;
}

function tree() {
  const vms = F.VMS.map((v) => {
    const kids = v.services
      .map((s) =>
        treeRow({
          kind: "stack",
          name: s,
          depth: 3,
          flags: F.SERVICES[s].flags,
          link:
            s === "photos"
              ? (l) => go("service", l, { cls: "tree-link", attrs: 'data-nav="service ask"' })
              : null,
        }),
      )
      .join("");
    const flags = v.services.flatMap((s) => F.SERVICES[s].flags);
    return treeRow({
      kind: "vm",
      name: v.name,
      depth: 2,
      flags,
      state: v.state === "stopped" ? pill("VM", "stopped", { compact: true, name: v.name }) : "",
      children: kids,
    });
  }).join("");
  const share = treeRow({ kind: "share", name: "share-example-01", depth: 2 });
  const node = treeRow({ kind: "host", name: F.NODE.name, depth: 1, children: vms + share });
  const realm = treeRow({
    kind: "realm",
    name: F.REALM,
    depth: 0,
    link: (l) => go("home", l, { cls: "tree-link", attrs: 'data-nav="home backups"' }),
    children: node,
  });
  return `<nav class="tree" id="tree" aria-label="Estate"><div class="tree-head"><h2>Estate</h2><button type="button" class="btn icon ghost tree-close" data-action="toggle-tree" aria-label="Close the estate tree">${icon("close")}</button></div><ul class="tree-list">${realm}</ul><p class="tree-note muted">A stack with one service is one row. A flag is the entity's top item; the number counts the rest.</p><div class="tree-pages"><h2>Pages</h2>${topLinks()}</div></nav>`;
}

const TOP = [
  ["Plans", "approve", 2],
  ["Timeline", "timeline"],
  ["Agents", "run", 1],
  ["Audit", null],
];
const topLinks = () =>
  TOP.map(([label, target, count]) => {
    const inner = `${label}${count ? `<span class="count" aria-label="${count} need you">${count}</span>` : ""}`;
    return target
      ? `<a href="?screen=${target}" data-go="${target}" data-nav="${target}">${inner}</a>`
      : `<a href="#" data-inert>${inner}</a>`;
  }).join("");

// ---- Coverage matrix -------------------------------------------------------------------------------

function matrix() {
  const head = F.COVERAGE_COLS.map((c) => {
    const label = `<span>${c.label}</span>`;
    return `<th scope="col" class="mx-col">${c.key === "backed-up" || c.key === "restore-tested" ? go("backups", label, { attrs: `title="Open ${c.label} across the estate"` }) : inert(label)}</th>`;
  }).join("");
  const rows = Object.entries(F.SERVICES)
    .map(([name, s]) => {
      const cells = s.coverage
        .map((st, i) => {
          const c = F.COVERAGE_COLS[i];
          return `<td class="mx-cell">${pill(c.family, st, { compact: true, name: `${name}, ${c.label.toLowerCase()}` })}</td>`;
        })
        .join("");
      const flags = s.flags.length
        ? s.flags.map((f) => flag(f)).join("")
        : `<span class="muted">nothing</span>`;
      return `<tr><th scope="row"><span class="cell-main">${ent(name, "stack")}</span><span class="cell-note muted mono">${s.vm}${s.state === "stopped" ? ", stopped" : ""}</span><span class="mx-flags-inline">${s.flags.map((f) => flag(f)).join("")}</span></th>${cells}<td class="mx-flags">${flags}</td></tr>`;
    })
    .join("");
  const totals = F.COVERAGE_COLS.map((c, i) => {
    const ok = Object.values(F.SERVICES).filter(
      (s) => findState(c.family, s.coverage[i]).hue === "ok",
    ).length;
    return `<td class="mx-cell mono">${ok}/7</td>`;
  }).join("");
  const legend = [
    ["Check", "up"],
    ["Check", "flapping"],
    ["Check", "silent"],
    ["Backup", "verified"],
    ["Backup", "failed"],
    ["Backup", "missing"],
    ["Backup", "unverified"],
    ["Proof age", "fresh"],
    ["Proof age", "due"],
    ["Proof age", "overdue"],
    ["Proof age", "none"],
    ["Coverage", "covered"],
    ["Coverage", "gap"],
    ["Drift", "in-sync"],
    ["Drift", "drifted"],
    ["Drift", "unchecked"],
  ]
    .map(([f, s]) => pill(f, s))
    .join("");
  return `<div class="tbl-wrap"><table class="tbl matrix"><caption class="sr-only">Coverage: each service against seven kinds of cover, and what needs you</caption><thead><tr><th scope="col">Service</th>${head}<th scope="col" class="mx-flags">Needs you</th></tr></thead><tbody>${rows}</tbody><tfoot><tr><th scope="row">Covered</th>${totals}<td class="mx-flags muted">9 items across 5 services</td></tr></tfoot></table></div>
<details class="legend" open><summary>Legend: a cell is a pill without its label</summary><div class="legend-pills">${legend}</div></details>
<p class="muted note">Rows are ordered by what needs you first. A column heading opens that column across the estate. Certificate expiry has no column: it shows only under "Needs you".</p>`;
}

// ---- Entity page with tabs --------------------------------------------------------------------------

const TABS = [
  ["overview", "Overview"],
  ["backups", "Backups", ["Proof age", "overdue"]],
  ["health", "Health"],
  ["changes", "Changes", ["Run", "input-required"]],
  ["deps", "Dependencies"],
  ["logs", "Logs"],
  ["docs", "Docs"],
  ["secrets", "Secrets"],
];

function entityPage() {
  const s = photosSections();
  const tabs = TABS.map(
    ([k, label, f], i) =>
      `<button type="button" role="tab" id="tab-${k}" data-tab="${k}" aria-selected="${i === 0}" aria-controls="panel-${k}" tabindex="${i === 0 ? 0 : -1}">${label}${f ? flag(f, { compact: true, name: label }) : ""}</button>`,
  ).join("");
  const open = (k, l) =>
    `<button type="button" class="btn ghost" data-open-tab="${k}">${l}${icon("chevron")}</button>`;
  const glance = `<section class="card" aria-labelledby="glance-h"><header class="card-head"><h2 id="glance-h">At a glance</h2><span class="muted card-meta">One line per tab</span></header><ul class="rows glance">
<li><span class="g-k">Backups</span><span class="row-main">${pill("Backup", "verified")} 1 d ago ${pill("Proof age", "overdue", { detail: "94 d" })}</span>${open("backups", "Backups")}</li>
<li><span class="g-k">Health</span><span class="row-main">${pill("Check", "up", { count: 4 })} of 4 checks</span>${open("health", "Health")}</li>
<li><span class="g-k">Changes</span><span class="row-main">${pill("Run", "input-required")} investigator paused at 14:18</span>${open("changes", "Changes")}</li>
<li><span class="g-k">Dependencies</span><span class="row-main">Depends on 3, used by 0</span>${open("deps", "Dependencies")}</li>
<li><span class="g-k">Logs</span><span class="row-main mono">14:19:52 GET /api/assets 200 2412ms</span>${open("logs", "Logs")}</li>
<li><span class="g-k">Docs</span><span class="row-main">3 documents, newest 9 days old</span>${open("docs", "Docs")}</li>
<li><span class="g-k">Secrets</span><span class="row-main">3 names, oldest rotation 210 d ago</span>${open("secrets", "Secrets")}</li>
</ul></section>`;
  const panels = {
    overview: `<div class="svc-grid"><div class="svc-col">${s.explain}${glance}</div><div class="svc-col">${s.placement}</div></div>`,
    backups: s.backups,
    health: s.health,
    changes: s.changes,
    deps: s.deps,
    logs: s.logs,
    docs: s.docs,
    secrets: s.secrets,
  };
  const actions = [
    `<button type="button" class="btn">Restart</button>`,
    `<button type="button" class="btn">Deploy</button>`,
    `<button type="button" class="btn" data-action="open-cmd">${icon("ask")}Ask about photos ${kbd("Ctrl K")}</button>`,
  ];
  return `${photosHeader(actions)}<div class="tabs" role="tablist" aria-label="photos">${tabs}</div>${TABS.map(([k], i) => `<div class="tab-panel" role="tabpanel" id="panel-${k}" aria-labelledby="tab-${k}" tabindex="0"${i === 0 ? "" : " hidden"}>${panels[k]}</div>`).join("")}`;
}

// ---- Command bar -----------------------------------------------------------------------------------

function commandBar() {
  const goItem = (kind, name, target, sub) => {
    const inner = `${icon(kind)}<span class="mono ci-main">${name}</span><span class="muted ci-sub">${sub}</span>`;
    return `<li data-text="${name} ${sub}">${target ? go(target, inner, { cls: "cmd-item" }) : inert(inner, "cmd-item")}</li>`;
  };
  const entities = [
    goItem("stack", "photos", "service", "service on vm-example-02"),
    goItem("realm", F.REALM, "home", "coverage"),
    ...Object.entries(F.SERVICES)
      .filter(([n]) => n !== "photos")
      .map(([n, s]) => goItem("stack", n, null, `service on ${s.vm}`)),
    ...F.VMS.map((v) => goItem("vm", v.name, null, `VM, ${v.state}`)),
    goItem("host", F.NODE.name, null, "node"),
    goItem("share", "share-example-01", null, "share"),
    goItem("plan", "Plans", "approve", "page"),
    goItem("timeline", "Timeline", "timeline", "page"),
    goItem("run", "Agents", "run", "page"),
  ].join("");
  const runItem = (label, scope) =>
    `<li data-text="${label}" data-for-scope="${scope}"><button type="button" class="cmd-item">${icon("deploy")}<span class="ci-main">${label}</span><span class="muted ci-sub">opens a plan</span></button></li>`;
  const runs = [
    runItem("Restart photos", "entity"),
    runItem("Deploy photos", "entity"),
    runItem("Schedule a restore test of photos", "entity"),
    runItem("Run a drift check on every stack", "realm"),
    runItem("Start an investigator run", "realm"),
  ].join("");
  return `<div class="cmd-scrim" data-action="close-cmd" hidden></div>
<div class="cmd" id="cmd" role="dialog" aria-modal="true" aria-labelledby="cmd-label" data-scope="realm" data-mode="list" hidden>
<div class="cmd-input"><span class="cmd-scope" data-scope-chip="entity">${scopeChip("stack", "photos")}</span><span class="cmd-scope" data-scope-chip="realm">${scopeChip("realm", F.REALM, false)}</span><label class="sr-only" id="cmd-label" for="cmd-q">Go to, run or ask</label><input id="cmd-q" type="text" autocomplete="off" spellcheck="false" placeholder="Go to, run or ask"><button type="button" class="btn ghost cmd-esc" data-action="close-cmd" aria-label="Close the command bar">${kbd("Esc")}</button></div>
<div class="cmd-list">
<section aria-labelledby="cg-ask"><h2 id="cg-ask">Ask</h2><ul><li data-keep><button type="button" class="cmd-item" data-action="cmd-ask">${icon("ask")}<span class="ci-main" id="cmd-ask-text">${esc(F.ASK.question)}</span><span class="muted ci-sub">cited answer</span></button></li></ul></section>
<section aria-labelledby="cg-go"><h2 id="cg-go">Go to</h2><ul>${entities}</ul></section>
<section aria-labelledby="cg-run"><h2 id="cg-run">Run</h2><ul>${runs}</ul></section>
<p class="cmd-empty muted" hidden>Nothing matches. Press Enter to ask it as a question.</p>
</div>
<div class="cmd-answer" tabindex="-1" aria-label="Answer"><p class="msg-label">Question</p><p class="q-text">${esc(F.ASK.question)}</p><p class="msg-label">Answer</p>${answer(F.ASK)}${sourcesSummary(F.ASK)}<div class="row-actions">${inert("Continue in the Ask screen", "btn")}<button type="button" class="btn ghost" data-action="cmd-list">${icon("back")}Back to results</button></div><p class="muted note">The Ask screen keeps the scope and this turn. In this mock-up the link goes nowhere: C has no Ask page of its own among the seven screens.</p></div>
<div class="cmd-foot muted"><span>${kbd("↑")}${kbd("↓")} move</span><span>${kbd("Enter")} open</span><span>${kbd("Esc")} close</span></div>
</div>`;
}

export function renderC() {
  const servicePage = page(entityPage());
  const screens = [
    screen(
      "home",
      page(
        `${pageHead("Coverage", `${F.REALM}: 7 services against 7 kinds of cover.`)}${matrix()}`,
      ),
    ),
    screen("service ask", servicePage),
    screen(
      "backups",
      page(
        `${crumbs([go("home", "Coverage"), `<span aria-current="page">Backed up and restore-tested</span>`])}${pageHead("Backups", "Two columns of the coverage matrix, opened across the estate.")}${backupsSummary()}${backupsTable()}`,
      ),
    ),
    screen(
      "approve",
      page(
        `${crumbs([inert("Plans"), `<span aria-current="page">plan-0041</span>`])}${pageHead(F.PLAN.title, "A plan waits for your approval. Nothing runs until you approve and apply it.")}${planCard()}`,
      ),
    ),
    screen(
      "timeline",
      page(
        `${pageHead("Timeline", "What changed, who or what changed it, in one list.", `<span class="scope-line"><span class="muted">Scope</span> ${scopeChip("realm", F.REALM, false)}</span>`)}${timelineBody()}`,
      ),
    ),
    screen(
      "run",
      page(`${crumbs([inert("Agents"), `<span aria-current="page">run-0117</span>`])}${runBody()}`),
    ),
  ].join("\n");
  return `<div class="app c-app" data-tree="closed">${skip}
<header class="topbar" role="banner"><button type="button" class="btn icon ghost tree-toggle-btn" data-action="toggle-tree" aria-expanded="false" aria-controls="tree" aria-label="Estate tree and pages">${icon("tree")}</button>${wordmark}<button type="button" class="cmd-field" data-action="open-cmd" aria-haspopup="dialog" aria-label="Open the command bar: go to, run or ask">${icon("search")}<span class="cf-text">Go to, run or ask</span>${kbd("Ctrl K")}</button><nav class="c-nav" aria-label="Pages">${topLinks()}</nav><span class="grow"></span>${themeToggle}<span class="app-user">${actor(["operator", F.OPERATOR])}</span></header>
<div class="c-body">
${tree()}
<div class="scrim tree-scrim" data-action="toggle-tree" hidden></div>
<main id="main" tabindex="-1">
${screens}
</main>
</div>
${commandBar()}${hoverCard}</div>`;
}
