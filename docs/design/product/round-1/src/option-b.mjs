// Option B, Inbox: home is one ranked list of what needs the operator; selecting an item opens its
// evidence in place. Five top-level items; reports are filtered views of Estate.
import * as F from "./fixture.mjs";
import {
  actor,
  ageMeter,
  crumbs,
  diffView,
  ent,
  esc,
  flag,
  go,
  icon,
  inert,
  pageHead,
  pill,
  sparkline,
  timelineGroup,
} from "./parts.mjs";
import {
  askScreen,
  backupsSummary,
  backupsTable,
  photosPage,
  planCard,
  runBody,
  scopeChip,
  timelineBody,
} from "./screens.mjs";
import { hoverCard, page, screen, skip, themeToggle, wordmark } from "./shell.mjs";

const NAV = [
  ["Inbox", "home approve", "home", "bell", F.INBOX.length],
  ["Estate", "service backups", "backups", "service"],
  ["Timeline", "timeline", "timeline", "timeline"],
  ["Ask", "ask", "ask", "ask"],
  ["Agents", "run", "run", "run"],
];

const nav = () =>
  `<nav class="b-nav" aria-label="Main">${NAV.map(
    ([label, screens, target, ic, count]) =>
      `<a href="?screen=${target}" data-go="${target}" data-nav="${screens}">${icon(ic)}<span>${label}</span>${count ? `<span class="count" aria-label="${count} need you">${count}</span>` : ""}</a>`,
  ).join("")}</nav>`;

const userMenu = `<details class="menu"><summary aria-label="Account and admin: ${F.OPERATOR}">${actor(["operator", F.OPERATOR])}${icon("chevronDown")}</summary><div class="menu-pop"><p class="menu-h">Admin</p><ul>${["Audit", "Policy", "Secrets", "Agent keys", "Settings"].map((l) => `<li>${inert(l)}</li>`).join("")}</ul><hr><ul><li>${inert("Sign out")}</li></ul></div></details>`;

// ---- Inbox list ------------------------------------------------------------------------------------

function inboxItem(i, n) {
  const target = i.id === "plan" ? "approve" : "home";
  return `<li><a class="inbox-item" href="?screen=${target}&item=${i.id}" data-go="${target}" data-item="${i.id}"><span class="ii-rank mono" aria-hidden="true">${n + 1}</span><span class="ii-body"><span class="ii-top">${flag(i.pill)}<span class="ii-since muted">${i.since} ${i.sinceLabel}</span></span><span class="ii-title">${esc(i.title)}</span><span class="ii-meta"><span class="mono muted">${i.entity}</span><span class="ii-action">${i.action}${icon("chevron")}</span></span></span></a></li>`;
}

// ---- Evidence views ---------------------------------------------------------------------------------

const facts = (rows) =>
  `<table class="tbl compact ev-facts"><thead><tr><th scope="col">Fact</th><th scope="col">Source</th><th scope="col">Age</th></tr></thead><tbody>${rows.map(([f, s, a]) => `<tr><td>${f}</td><td class="mono muted">${s}</td><td class="mono muted">${a}</td></tr>`).join("")}</tbody></table>`;

function reason(label, id) {
  return `<details class="reason"><summary class="btn">${label}</summary><div class="reason-pop"><label for="${id}">Reason, kept in the audit log</label><input id="${id}" type="text" placeholder="Why this can wait"><button type="button" class="btn">${label}</button></div></details>`;
}

function evidence(id, { rows, body = "", primary = "", note = "", ask = true }) {
  const i = F.INBOX.find((x) => x.id === id);
  const n = F.INBOX.indexOf(i) + 1;
  return `<article class="evidence" data-evidence="${id}" aria-labelledby="ev-${id}" hidden>
<div class="ev-bar">${go("home", `${icon("back")}Inbox`, { cls: "btn ev-back" })}<span class="muted">Item ${n} of ${F.INBOX.length}</span></div>
<header class="ev-head">${flag(i.pill)}<h2 id="ev-${id}" tabindex="-1">${esc(i.title)}</h2><p class="muted ev-sub">${ent(i.entity)}<span>${i.since} ${i.sinceLabel}</span></p></header>
<div class="ev-actions" role="group" aria-label="Actions for this item">${primary}${ask ? go("ask", `${icon("ask")}Ask about this`, { cls: "btn" }) : ""}${reason("Snooze", `snooze-${id}`)}${reason("Dismiss", `dismiss-${id}`)}</div>
${note ? `<p class="muted note">${note}</p>` : ""}
<section aria-label="Evidence"><h3 class="ev-h">Evidence</h3>${facts(rows)}</section>
${body}
</article>`;
}

const incident = F.TIMELINE.find((r) => r.incident).incident;
const proof = F.BACKUPS.find((b) => b.service === "photos").proof;
const btn = (l, primary = true) =>
  `<button type="button" class="btn${primary ? " primary" : ""}">${l}</button>`;

function evidences() {
  return [
    evidence("plan", {
      rows: [
        ["Image media-server 1.43.0 is published", "registry.example.internal", "5 h ago"],
        ["plan-0041 was proposed by agent-updater", "plans", "1 h 15 m ago"],
        ["media-server health check is up", "checks", "20 s ago"],
      ],
      note: "Approve or reject in the plan below.",
      body: planCard(),
    }),
    evidence("incident", {
      primary: `${btn("Acknowledge")}${btn("Open a plan: prune wiki logs", false)}`,
      rows: [
        ["Disk on vm-example-03 is at 87 percent; the threshold is 85", "alerts", "20 s ago"],
        ["The alert has fired since 13:40", "alerts", "20 s ago"],
        ["wiki restarted at 13:47 and at 13:58", "docker: vm-example-03", "1 min ago"],
        [
          "wiki container logs hold 11.8 GB; no log cap is set",
          "docker: vm-example-03",
          "1 min ago",
        ],
      ],
      body: `<section aria-label="Disk use"><h3 class="ev-h">Disk use, 6 hours</h3><p class="kv">${sparkline({ values: [71, 72, 74, 76, 79, 82, 85, 87], forecast: [87, 91, 95], threshold: 95, last: "87 %", note: "reaches 95 percent in about 3 hours" }, "Disk use")}<span class="muted">Forecast: 95 percent in about 3 hours.</span></p></section><section aria-label="Events"><h3 class="ev-h">Events in this incident</h3><div class="card"><ol class="tl-list">${timelineGroup(incident, go("timeline", "Timeline"))}</ol></div></section>`,
    }),
    evidence("backup-failed", {
      primary: btn("Open a retry plan"),
      rows: [
        [
          "The run at 08:20 failed: the repository lock was held by another run",
          "backup repository",
          "2 min ago",
        ],
        ["The run before it was verified", "backup repository", "1 d 6 h ago"],
        ["Restore proof is 82 days old; the limit is 90", "backup repository", "2 min ago"],
      ],
      body: `<p class="ev-more">${go("backups", "See every backup in Estate")}</p>`,
    }),
    evidence("backup-missing", {
      primary: btn("Open a plan to add it"),
      rows: [
        [
          "Volume wiki-db (2.1 GB) is mounted by container wiki-db",
          "docker: vm-example-03",
          "1 min ago",
        ],
        ["No backup job includes wiki-db", "backup repository", "2 min ago"],
        [
          `docs/services/wiki.md says "backed up nightly" ${pill("Marker", "stale-data")}`,
          "docs/services/wiki.md v4",
          "41 d ago",
        ],
      ],
      body: `<p class="ev-more">${go("backups", "See every backup in Estate")}</p>`,
    }),
    evidence("cert", {
      primary: btn("Open a renewal plan"),
      rows: [
        [
          "The certificate for wiki.example.internal expires in 6 days",
          "reverse-proxy: certificates",
          "1 h ago",
        ],
        [
          "Automatic renewal failed 3 days ago: DNS challenge timed out",
          "reverse-proxy: logs",
          "3 d ago",
        ],
        [
          "4 other certificates are valid for more than 30 days",
          "reverse-proxy: certificates",
          "1 h ago",
        ],
      ],
      body: `<p class="ev-more">${inert("See every expiry in Estate")}</p>`,
    }),
    evidence("proof", {
      primary: btn("Schedule a restore test"),
      rows: [
        [
          `The last restore test of photos was 94 days ago ${ageMeter(proof)}`,
          "backup repository",
          "2 min ago",
        ],
        ["The last backup was verified", "backup repository", "1 d ago"],
        ["The restore runbook is docs/runbooks/restore-photos.md", "documents, v3", "94 d ago"],
      ],
      body: `<p class="ev-more">${go("backups", "See every backup in Estate")}</p>`,
    }),
    evidence("run", {
      primary: `${go("run", "Open the run", { cls: "btn primary" })}${go("approve", "Review plan-0042", { cls: "btn" })}`,
      ask: false,
      rows: [
        ["The run paused at 14:18 and waits on plan-0042", "agent runs: run-0117", "now"],
        [
          "Leading hypothesis: vm-example-02 is short of memory (97 percent of 4 GB)",
          "run-0117, call 4",
          "8 min ago",
        ],
        ["7 tool calls: 6 read-only, 1 write proposal", "agent runs: run-0117", "now"],
      ],
      note: "plan-0042 is not a separate inbox item: it belongs to this run and is decided from it.",
    }),
    evidence("drift", {
      primary: `${btn("Open a plan: restore the repo version")}${btn("Keep the host version: open a commit", false)}`,
      rows: [
        [
          "The compose file on vm-example-01 differs from the repo at a1b2c3d by 1 line",
          "drift check",
          "1 h 50 m ago",
        ],
        [
          "The file on the host was modified yesterday at 21:14",
          "vm-example-01: file metadata",
          "1 h 50 m ago",
        ],
        ["No plan or deploy touched reverse-proxy in the last 7 days", "timeline", "now"],
      ],
      body: `<section aria-label="Diff"><h3 class="ev-h">The difference</h3>${diffView(F.DRIFT, "Repo against host")}</section>`,
    }),
    evidence("update", {
      primary: go("approve", "Open plan-0041", { cls: "btn primary", item: "plan" }),
      rows: [
        [
          "media-server 1.43.0 is available; 1.42.1 is running",
          "registry.example.internal",
          "5 h ago",
        ],
        ["plan-0041 already proposes this update", "plans", "1 h 15 m ago"],
      ],
      note: "Shown as its own item until plan-0041 is decided. It is item 1 in the inbox.",
      body: `<section aria-label="Changelog"><h3 class="ev-h">What 1.43.0 changes</h3><ul class="bullets">${F.CHANGELOG.map((c) => `<li>${c}</li>`).join("")}</ul></section>`,
    }),
  ].join("\n");
}

const quiet = `<div class="quiet" data-evidence="">
<h2>Nothing selected</h2><p class="muted">Select an item to see its evidence and its action.</p>
<section class="card" aria-labelledby="quiet-h"><header class="card-head"><h2 id="quiet-h">Quiet: checked and not in the inbox</h2></header><ul class="rows">
<li>${pill("Backup", "verified", { count: 4 })}<span class="row-main">of 7 services backed up and verified in the last day</span>${go("backups", "Backups")}</li>
<li>${pill("Check", "up", { count: 22 })}<span class="row-main">checks up, 0 down, 1 silent (home-automation, stopped)</span>${inert("Health")}</li>
<li>${pill("Expiry", "valid", { count: 4 })}<span class="row-main">certificates valid for more than 30 days</span>${inert("Expiry")}</li>
<li>${pill("Drift", "in-sync", { count: 5 })}<span class="row-main">of 7 stacks match the repo, 1 unchecked</span>${inert("Drift")}</li>
<li>${pill("Update", "current", { count: 6 })}<span class="row-main">of 7 images are current</span>${inert("Updates")}</li>
</ul></section>
<section class="card" aria-labelledby="src-h"><header class="card-head"><h2 id="src-h">Sources reporting</h2><span class="muted card-meta">An inbox is only as good as what feeds it</span></header><ul class="rows">
<li>${pill("Check", "up")}<span class="row-main mono">pve-example-01</span><span class="muted mono row-age">20 s ago</span></li>
<li>${pill("Check", "up")}<span class="row-main">docker on 3 of 4 VMs</span><span class="muted mono row-age">1 min ago</span></li>
<li>${pill("Check", "silent")}<span class="row-main">docker on <span class="mono">vm-example-04</span>: VM stopped</span><span class="muted mono row-age">9 d ago</span></li>
<li>${pill("Check", "up")}<span class="row-main">backup repository</span><span class="muted mono row-age">2 min ago</span></li>
<li>${pill("Check", "up")}<span class="row-main">alerts</span><span class="muted mono row-age">20 s ago</span></li>
</ul></section>
<p class="muted note">Ranking: plans to approve, incidents, failed backups, missing backups, expiries, overdue proofs, agents waiting, drift, updates. Within a rank, oldest first.</p>
</div>`;

function inbox() {
  return `<div class="inbox"><div class="inbox-list"><div class="inbox-head"><h1 id="inbox-h">Inbox</h1><p class="muted">${F.INBOX.length} items need you. Ranked by what cannot wait.</p><p class="quiet-line muted">${pill("Check", "up", { count: 22 })} checks quiet, 4 of 5 sources reporting.</p></div><ol class="inbox-items" aria-labelledby="inbox-h">${F.INBOX.map(inboxItem).join("")}</ol><p class="inbox-foot muted">Snoozed: 0. Dismissed this week: 2. ${inert("Show")}</p></div><div class="inbox-detail" aria-live="off">${quiet}${evidences()}</div></div>`;
}

// ---- Estate ----------------------------------------------------------------------------------------

function estateBackups() {
  const kinds = [
    ["All", 14],
    ["Hosts", 1],
    ["VMs", 4],
    ["Services", 7],
    ["Shares", 1],
  ]
    .map(
      ([k, c], i) =>
        `<button type="button" class="chip-btn" aria-pressed="${i === 3}">${k} <span class="mono">${c}</span></button>`,
    )
    .join("");
  const reports = ["Backups", "Expiry", "Drift", "Updates", "Health"]
    .map((k, i) => `<button type="button" class="chip-btn" aria-pressed="${i === 0}">${k}</button>`)
    .join("");
  return `${pageHead("Estate", "Hosts, VMs, stacks and services in one list. A report is this list with its columns swapped.")}
<div class="estate-tools"><label class="search"><span class="sr-only">Search the estate</span>${icon("search")}<input type="search" placeholder="Search hosts, VMs, stacks, services"></label><div class="filters" role="group" aria-label="Kind">${kinds}</div><div class="filters" role="group" aria-label="Report"><span class="muted">Report</span>${reports}</div></div>
${backupsSummary()}${backupsTable()}`;
}

const svcActions = [
  `<button type="button" class="btn">Restart</button>`,
  `<button type="button" class="btn">Deploy</button>`,
  go("ask", `${icon("ask")}Ask about this`, { cls: "btn" }),
];

const svcInbox = `<section class="svc-inbox" aria-labelledby="svc-inbox-h"><h2 id="svc-inbox-h">In your inbox</h2><ul>${[
  "proof",
  "run",
]
  .map((id) => {
    const i = F.INBOX.find((x) => x.id === id);
    return `<li>${go("home", `${flag(i.pill)}<span>${esc(i.title)}</span>${icon("chevron")}`, { item: id, cls: "svc-inbox-item" })}</li>`;
  })
  .join("")}</ul></section>`;

export function renderB() {
  const screens = [
    screen("home approve", inbox(), "fill"),
    screen(
      "service",
      page(
        `${crumbs([go("backups", "Estate"), `<span aria-current="page">photos</span>`])}${photosPage(svcActions, svcInbox)}`,
      ),
    ),
    screen("backups", page(estateBackups())),
    screen(
      "timeline",
      page(
        `${pageHead("Timeline", "What changed, who or what changed it, in one list.")}${timelineBody(go("home", "Open the incident", { item: "incident" }))}`,
      ),
    ),
    screen(
      "run",
      page(`${crumbs([inert("Agents"), `<span aria-current="page">run-0117</span>`])}${runBody()}`),
    ),
    screen(
      "ask",
      askScreen(scopeChip("Siren", "incident: Disk pressure on vm-example-03")),
      "fill",
    ),
  ].join("\n");
  return `<div class="app b-app">${skip}
<header class="topbar" role="banner">${wordmark}${nav()}<span class="grow"></span>${themeToggle}${userMenu}</header>
<main id="main" tabindex="-1">
${screens}
</main>${hoverCard}</div>`;
}
